<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertCircle, ArrowUpRight, CheckCheck, ChevronDown, ExternalLink, Image, Info, Link2, LoaderCircle, Plug, RefreshCw, Send, ShieldCheck, X } from 'lucide-vue-next'
import type { ArticleDraft } from '../types'
import type { AccountState, DeliveryResult, SyncRun, SyncTarget, WechatSyncApi } from '../sync/types'
import { syncTargets, extensionStore, extensionWebsite, platformGroups, targetGroup } from '../sync/targets'
import { checkTargetAccounts, sendDraftBatch, waitForSyncApi } from '../sync/bridge'
import { checkQieAccount, detectQieHelper, qieExtensionDownload, sendQieDraft } from '../sync/qie'
import { qie } from '../profiles/qie'
import { prepareSyncPost } from '../sync/prepare'
import { existingDelivery, recentSyncRuns, reserveSyncRun, saveSyncRun } from '../sync/history'
import { draftSnapshot } from '../core/storage'
import { usedAssets } from '../core/images'
import { characterCount } from '../core/check'
import { configuredSiteAccounts, rememberSiteTargets, savedSiteTargets } from '../sync/sites'
import { validatePlatformLimits, validateSyncTransfer } from '../sync/preflight'
import { buildStaticBlogPackage } from '../core/static-blog'
import { downloadBlob, safeFilename } from '../core/export'
import { httpUrl } from '../core/sanitize'
import { isSourceLayout } from '../core/source-layout'

const props = defineProps<{ open: boolean; article: ArticleDraft }>()
const emit = defineEmits<{ close: []; images: []; preview: [id: string] }>()
const connection = ref<'unchecked' | 'checking' | 'ready' | 'missing'>('unchecked')
const qieConnection = ref<'unchecked' | 'checking' | 'ready' | 'missing'>('unchecked')
const nativeTargets = syncTargets.filter(target => target.provider !== 'xingchen-qie')
const siteTargets = ref<SyncTarget[]>(savedSiteTargets())
const targets = computed(() => [...syncTargets, ...siteTargets.value])
const accounts = ref<AccountState[]>(targets.value.map(target => ({ targetId: target.id, status: 'unchecked' })))
const query = ref('')
const activeGroup = ref('all')
const onlyConnected = ref(false)
const exporting = ref(false)
const selected = ref<string[]>([])
const coverId = ref('')
const guideOpen = ref(false)
const busy = ref(false)
const checking = ref(false)
const error = ref('')
const notice = ref('')
const history = ref<SyncRun[]>([])
const liveRun = ref<SyncRun | null>(null)
const acknowledgeRetry = ref(false)
const duplicateIds = ref<string[]>([])
const reviewCandidate = ref<{ runId: string; targetId: string } | null>(null)
const reviewConfirmed = ref(false)
let historyQueue = Promise.resolve()
let detectionGeneration = 0

const assets = computed(() => usedAssets(props.article))
const missingImages = computed(() => assets.value.filter(asset => !asset.blob && !httpUrl(asset.publishedSrc) && !httpUrl(asset.originalSrc)).length)
const remoteImages = computed(() => assets.value.filter(asset => !asset.blob && (httpUrl(asset.publishedSrc) || httpUrl(asset.originalSrc))).length)
const titleLength = computed(() => characterCount(props.article.title))
const runForArticle = computed(() => liveRun.value?.articleId === props.article.id ? liveRun.value : null)
const displayedRuns = computed(() => [
  ...(runForArticle.value ? [runForArticle.value] : []),
  ...history.value.filter(run => run.id !== runForArticle.value?.id),
].slice(0, 5))
const selectedStates = computed(() => accounts.value.filter(state => selected.value.includes(state.targetId)))
const canStart = computed(() => !busy.value && !exporting.value && !checking.value && selected.value.length > 0 && selectedStates.value.length === selected.value.length && selectedStates.value.every(state => state.status === 'connected') && !!props.article.title.trim() && !missingImages.value)
const titleWarning = computed(() => selected.value.some(id => ['toutiao', 'baijiahao'].includes(id)) && titleLength.value > 30)
const visibleTargets = computed(() => targets.value.filter(target => (activeGroup.value === 'all' || targetGroup(target) === activeGroup.value) && (!onlyConnected.value || accountState(target.id).status === 'connected') && `${target.name} ${target.adapterId} ${target.home}`.toLowerCase().includes(query.value.trim().toLowerCase())))

function accountState(id: string) { return accounts.value.find(state => state.targetId === id)! }
function statusLabel(status: AccountState['status'], id: string) {
  if (status === 'unavailable') return id === 'qie' ? '需要专用扩展' : connection.value === 'ready' ? '当前插件未支持' : '需要连接插件'
  return ({ unchecked: '尚未检测', checking: '正在检测', connected: '已登录', 'signed-out': '需要登录', error: '需核对登录' })[status]
}
function deliveryLabel(status: DeliveryResult['status']) { return ({ queued: '等待处理', working: '正在同步', saved: '插件确认已保存', review: '需要官网核对', failed: '同步失败', unknown: '结果待核对' })[status] }
function targetName(id: string) { return targets.value.find(target => target.id === id)?.name || id }
function targetHome(id: string) { return targets.value.find(target => target.id === id)?.home || extensionWebsite }
function timeLabel(time: number) { return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(time) }
function summary(run: SyncRun) {
  const saved = run.results.filter(result => result.status === 'saved').length
  if (!run.finishedAt && run.id === liveRun.value?.id && busy.value) return '正在同步'
  return `${saved} 个平台确认保存草稿`
}

async function refreshHistory() {
  const articleId = props.article.id
  try {
    const rows = await recentSyncRuns(articleId)
    if (props.article.id === articleId) history.value = rows
  } catch { error.value = '本机同步记录暂时无法读取，请先检查插件和官网中的既有草稿。' }
}

async function allowReviewedRetry() {
  const candidate = reviewCandidate.value
  if (!candidate || !reviewConfirmed.value || busy.value) return
  const run = displayedRuns.value.find(item => item.id === candidate.runId)
  if (!run) return
  const updated: SyncRun = { ...run, results: run.results.map(result => result.targetId === candidate.targetId && ['unknown', 'review'].includes(result.status) ? { ...result, status: 'failed', userReviewedAt: Date.now(), message: '用户已检查官网，确认需要重新投递。' } : result) }
  try {
    await saveSyncRun(updated)
    if (liveRun.value?.id === updated.id) liveRun.value = updated
    reviewCandidate.value = null; reviewConfirmed.value = false; duplicateIds.value = []; error.value = ''
    await refreshHistory()
    notice.value = '核对结果已记录，可以重新勾选这个平台投递。'
  } catch { error.value = '核对记录未能保存，请稍后再试。' }
}

function setAccount(state: AccountState) {
  const previous = accounts.value.find(item => item.targetId === state.targetId)
  accounts.value = previous ? accounts.value.map(item => item.targetId === state.targetId ? state : item) : [...accounts.value, state]
  if (state.status !== 'connected' || previous?.account?.uid !== state.account?.uid || previous?.account?.home !== state.account?.home) selected.value = selected.value.filter(id => id !== state.targetId)
}

async function loadSites(api: WechatSyncApi, update = setAccount) {
  const found = await configuredSiteAccounts(api)
  const merged = new Map(siteTargets.value.map(target => [target.id, target]))
  found.targets.forEach(target => merged.set(target.id, target))
  siteTargets.value = [...merged.values()].slice(-30)
  rememberSiteTargets(siteTargets.value)
  for (const target of siteTargets.value) update(found.states.find(state => state.targetId === target.id) || { targetId: target.id, status: 'signed-out', message: '请在文章同步助手中重新连接这个网站。' })
  return found
}

async function refreshSites() {
  if (busy.value || checking.value || exporting.value) return
  checking.value = true; error.value = ''; notice.value = '正在读取插件中已连接的网站…'
  try {
    const api = await waitForSyncApi(700)
    if (!api) throw new Error('请先安装或连接文章同步助手，再读取网站。')
    const found = await loadSites(api)
    activeGroup.value = 'sites'; query.value = ''; onlyConnected.value = false
    notice.value = found.targets.length ? `已读取 ${found.targets.length} 个网站，请核对网址和账号后勾选。` : '尚未读取到网站。请在文章同步助手中添加 WordPress、Typecho 或兼容博客，并完成连接测试。'
  } catch (failure) { error.value = failure instanceof Error ? failure.message : '网站配置未能读取。'; notice.value = '' }
  finally { checking.value = false }
}

async function exportBlog(kind: 'hexo' | 'hugo') {
  if (busy.value || exporting.value) return
  exporting.value = true; error.value = ''
  try {
    const snapshot = draftSnapshot(props.article)
    downloadBlob(await buildStaticBlogPackage(snapshot, kind), `${safeFilename(snapshot.title)}_${kind}_草稿包.zip`)
    notice.value = '博客草稿包已下载，包含正文与已取得的图片；请在自己的博客项目中预览。'
  } catch (failure) { error.value = failure instanceof Error ? failure.message : '草稿包未能生成。' }
  finally { exporting.value = false }
}

function selectVisible() {
  selected.value = [...new Set([...selected.value, ...visibleTargets.value.filter(target => accountState(target.id).status === 'connected').map(target => target.id)])]
}

async function detectConnection() {
  if (busy.value || checking.value) return
  const generation = ++detectionGeneration
  checking.value = true; error.value = ''; connection.value = 'checking'; qieConnection.value = 'checking'
  const previous = accounts.value
  accounts.value = targets.value.map(target => ({ targetId: target.id, status: 'checking' }))
  function update(state: AccountState) {
    if (generation !== detectionGeneration) return
    const last = previous.find(item => item.targetId === state.targetId)
    accounts.value = accounts.value.some(item => item.targetId === state.targetId) ? accounts.value.map(item => item.targetId === state.targetId ? state : item) : [...accounts.value, state]
    if (state.status !== 'connected' || last?.account?.uid !== state.account?.uid || last?.account?.home !== state.account?.home) selected.value = selected.value.filter(id => id !== state.targetId)
  }
  await Promise.all([
    (async () => {
      const api = await waitForSyncApi()
      if (generation !== detectionGeneration) return
      connection.value = api ? 'ready' : 'missing'
      if (!api) { targets.value.filter(target => target.provider !== 'xingchen-qie').forEach(target => update({ targetId: target.id, status: 'unavailable', message: '请安装或启用文章同步助手，再刷新本页面。' })); return }
      const sites = siteTargets.value.length ? loadSites(api, update).catch(() => siteTargets.value.forEach(target => update({ targetId: target.id, status: 'error', message: '网站配置没有刷新，请在插件中核对连接。' }))) : Promise.resolve()
      if (siteTargets.value.length) await new Promise(resolve => setTimeout(resolve, 140))
      await Promise.all([checkTargetAccounts(api, nativeTargets, update), sites])
    })(),
    (async () => {
      const connected = await detectQieHelper()
      if (generation !== detectionGeneration) return
      qieConnection.value = connected ? 'ready' : 'missing'
      update(connected ? await checkQieAccount() : { targetId: 'qie', status: 'unavailable', message: '请安装星辰企鹅号草稿助手，再刷新本页面。' })
    })(),
  ])
  if (accounts.value.some(state => state.status === 'unavailable')) guideOpen.value = true
  checking.value = false
}

function queueRecord(run: SyncRun) {
  const snapshot: SyncRun = JSON.parse(JSON.stringify(run))
  historyQueue = historyQueue.catch(() => {}).then(() => saveSyncRun(snapshot)).catch(() => { error.value = '同步记录未能写入本机，请记下当前结果并在官网核对。' })
}

async function startSync() {
  if (!canStart.value) return
  busy.value = true; error.value = ''; notice.value = ''; duplicateIds.value = []
  const snapshot = draftSnapshot(props.article)
  const chosenTargets = targets.value.filter(target => selected.value.includes(target.id))
  const initial = selectedStates.value.map(state => ({ ...state, account: state.account && { ...state.account } }))
  let submitted = false
  try {
    const legacy = chosenTargets.filter(target => target.provider !== 'xingchen-qie')
    const hasQie = chosenTargets.some(target => target.id === 'qie')
    const api = legacy.length ? await waitForSyncApi(700) : null
    if (legacy.length && !api) { connection.value = 'missing'; throw new Error('没有连接到文章同步助手，请刷新页面并重新检测。') }
    notice.value = '正在重新核对所选账号…'
    const hasSites = legacy.some(target => target.provider === 'wechatsync-cms')
    const sites = hasSites && api ? await configuredSiteAccounts(api) : { targets: [], states: [] }
    if (hasSites) await new Promise(resolve => setTimeout(resolve, 140))
    const checked = await Promise.all([api ? checkTargetAccounts(api, legacy.filter(target => target.provider !== 'wechatsync-cms')) : Promise.resolve([]), hasQie ? checkQieAccount().then(state => [state]) : Promise.resolve([]), Promise.resolve(sites.states)])
    const current = chosenTargets.map(target => checked.flat().find(state => state.targetId === target.id) || { targetId: target.id, status: 'signed-out' as const })
    current.forEach(state => { accounts.value = accounts.value.map(item => item.targetId === state.targetId ? state : item) })
    if (current.some(state => state.status !== 'connected' || state.account?.uid !== initial.find(item => item.targetId === state.targetId)?.account?.uid || state.account?.home !== initial.find(item => item.targetId === state.targetId)?.account?.home)) {
      selected.value = []; throw new Error('所选平台的登录状态或账号发生变化，请核对账号后重新勾选。')
    }
    notice.value = '正在准备正文和实际图片文件…'
    const prepared = await prepareSyncPost(snapshot, coverId.value)
    const sitePrepared = hasSites ? await prepareSyncPost(snapshot, coverId.value, { imageMode: 'public' }) : null
    const legacyPrepared = legacy.length ? sitePrepared ?? prepared : null
    const qiePrepared = hasQie ? await prepareSyncPost(snapshot, '', { profile: qie, requireFiles: true, maxImages: 12 }) : null
    validateSyncTransfer(legacyPrepared, qiePrepared)
    validatePlatformLimits(chosenTargets, prepared.post, snapshot)
    const fingerprintFor = (id: string) => chosenTargets.find(target => target.id === id)?.provider === 'wechatsync-cms' ? sitePrepared!.fingerprint : prepared.fingerprint
    const previousRuns = await recentSyncRuns(snapshot.id)
    const blocked = chosenTargets.filter((target, index) => existingDelivery(previousRuns, fingerprintFor(target.id), current[index]!.account!.uid, target.id))
    if (blocked.length) {
      duplicateIds.value = blocked.map(target => target.id)
      throw new Error(`${blocked.map(target => target.name).join('、')}已有本篇相同版本的投递记录，请先查看既有草稿；其他平台可单独勾选同步。`)
    }
    const previousFailures = previousRuns.some(run => run.results.some(result => (result.fingerprint || run.fingerprint) === fingerprintFor(result.targetId) && chosenTargets.some((target, index) => target.id === result.targetId && current[index]?.account?.uid === result.accountId) && result.status === 'failed' && !result.userReviewedAt))
    if (previousFailures && !acknowledgeRetry.value) throw new Error('上一次失败可能已留下部分草稿。请先到官网核对，再勾选确认后重试。')
    const now = Date.now()
    const run: SyncRun = {
      id: crypto.randomUUID(), articleId: snapshot.id, title: snapshot.title, fingerprint: prepared.fingerprint, startedAt: now,
      results: chosenTargets.map((target, index) => ({ targetId: target.id, accountId: current[index]!.account!.uid, accountName: current[index]!.account!.title, fingerprint: fingerprintFor(target.id), status: 'queued', message: '等待插件处理…', updatedAt: now })),
    }
    // Persist before any external write, so a reload never makes a submitted run disappear.
    await reserveSyncRun(run)
    liveRun.value = run; submitted = true; notice.value = ''
    const accept = (result: DeliveryResult) => {
      if (!liveRun.value || liveRun.value.id !== run.id) return
      liveRun.value.results = liveRun.value.results.map(item => item.targetId === result.targetId ? { ...result, fingerprint: item.fingerprint } : item)
      queueRecord(liveRun.value)
    }
    // Independent providers keep their own result; a failure cannot erase another saved draft.
    await Promise.all([
      (async () => {
        if (!api || !legacyPrepared) return
        try { (await sendDraftBatch(api, legacy, legacy.map(target => current.find(state => state.targetId === target.id)!.account!), legacyPrepared.post, accept)).forEach(accept) }
        catch { legacy.forEach(target => accept({ ...run.results.find(result => result.targetId === target.id)!, status: 'unknown', message: '同步助手未确认结果，请先在官网核对。', updatedAt: Date.now() })) }
      })(),
      (async () => { if (qiePrepared) accept(await sendQieDraft(current.find(state => state.targetId === 'qie')!.account!, qiePrepared.post, accept)) })(),
    ])
    liveRun.value = { ...liveRun.value!, finishedAt: Date.now() }
    queueRecord(liveRun.value)
    await historyQueue
    selected.value = []; acknowledgeRetry.value = false
    notice.value = '本次任务已返回结果，请逐个平台打开草稿核对。'
    await refreshHistory()
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '操作没有完成，请先核对官网草稿箱。'
    notice.value = ''
    if (submitted && liveRun.value && !liveRun.value.finishedAt) {
      liveRun.value.results = liveRun.value.results.map(result => ['queued', 'working'].includes(result.status) ? { ...result, status: 'unknown', message: '未能确认最终结果，请先检查官网草稿箱。' } : result)
      liveRun.value.finishedAt = Date.now(); queueRecord(liveRun.value); await historyQueue
    }
  } finally { busy.value = false }
}

watch(() => props.open, async open => {
  if (!open) return
  await refreshHistory()
  if (connection.value === 'unchecked' && !busy.value) await detectConnection()
})
watch(() => props.article.id, () => { coverId.value = ''; error.value = ''; duplicateIds.value = []; acknowledgeRetry.value = false; reviewCandidate.value = null; void refreshHistory() })
</script>

<template>
  <div v-if="open" class="modal-backdrop sync-backdrop" @click.self="emit('close')">
    <section class="modal sync-modal" role="dialog" aria-modal="true" aria-labelledby="sync-title">
      <header><div><div class="eyebrow">官网直达 · 草稿投递</div><h2 id="sync-title">平台草稿箱</h2><p class="sync-subtitle">文章在这里整理，草稿送到自己的平台账号。</p></div><button class="icon-button" aria-label="关闭平台草稿箱" @click="emit('close')"><X :size="21" /></button></header>

      <div class="sync-connection" :class="connection"><span class="sync-connection-icon"><LoaderCircle v-if="connection === 'checking'" class="spin" :size="20" /><Plug v-else :size="21" /></span><div><strong>{{ connection === 'ready' ? '已连接文章同步助手' : connection === 'checking' ? '正在检测插件与账号' : connection === 'missing' ? '还没有连接到同步插件' : '连接浏览器中的同步插件' }}</strong><p>{{ connection === 'ready' ? '登录状态来自当前浏览器，同步前会再次核对所选账号。' : '首次使用请安装一次插件，安装后刷新本页面。' }}</p></div><button class="button secondary small" :disabled="checking || busy" @click="detectConnection"><RefreshCw :class="{ spin: checking }" :size="14" />{{ checking ? '检测中' : '检测插件与账号' }}</button></div>
      <div class="sync-qie-connection" :class="qieConnection"><Plug :size="15" /><span>{{ qieConnection === 'ready' ? '企鹅号专用扩展已连接' : qieConnection === 'checking' ? '正在检测企鹅号专用扩展…' : '企鹅号需要另装星辰专用扩展' }}</span><a :href="qieExtensionDownload" download="星辰企鹅号草稿助手.zip">下载企鹅号专用扩展 <ArrowUpRight :size="12" /></a></div>

      <button class="sync-guide-toggle" @click="guideOpen = !guideOpen">{{ guideOpen ? '收起安装与使用说明' : '首次使用，看安装与登录步骤' }}<ChevronDown :class="{ rotated: guideOpen }" :size="14" /></button>
      <div v-if="guideOpen" class="sync-guide"><ol><li>除企鹅号外，图文平台复用“文章同步助手”，可用范围以当前插件的实际检测为准。<a :href="extensionStore" target="_blank" rel="noopener noreferrer">打开官方商店 <ArrowUpRight :size="12" /></a><a :href="extensionWebsite" target="_blank" rel="noopener noreferrer">项目官网</a></li><li>企鹅号：下载并解压上方专用扩展，在浏览器扩展管理页打开“开发人员模式”，选择“加载解压缩的扩展”，选中包含 manifest.json 的文件夹。已安装的同事继续使用原扩展。</li><li>在同一浏览器登录平台官网，刷新星辰页面并检测账号。独立博客先在文章同步助手中添加网站，再在下方读取配置。</li></ol><p>小红书为本浏览器的长文笔记草稿；抖音为长图文。需要打开的官网编辑页请保持打开。所有平台仍需核对正文、图片、封面和标签后再发布。</p></div>

      <div class="sync-catalog-heading"><strong>{{ syncTargets.length }} 个图文平台 · {{ siteTargets.length }} 个独立网站</strong><span>已登录 {{ accounts.filter(state => state.status === 'connected').length }} 个 · 已选 {{ selected.length }} 个</span></div>
      <div class="sync-catalog-search"><input v-model="query" type="search" aria-label="搜索图文平台" placeholder="搜索平台名称，例如：小红书、网易、博客园" /><label><input v-model="onlyConnected" type="checkbox" />只看已登录</label></div>
      <div class="sync-group-filters" aria-label="平台分类"><button :class="{ active: activeGroup === 'all' }" @click="activeGroup = 'all'">全部 {{ targets.length }}</button><button v-for="group in platformGroups" :key="group.id" :class="{ active: activeGroup === group.id }" @click="activeGroup = group.id">{{ group.name }} {{ targets.filter(target => targetGroup(target) === group.id).length }}</button></div>
      <div class="sync-selection-tools"><span>当前显示 {{ visibleTargets.length }} 个平台</span><button :disabled="busy || checking" @click="selectVisible">选择当前已登录</button><button :disabled="busy || !selected.length" @click="selected = []">清空选择</button></div>

      <div class="sync-platform-grid">
        <article v-for="target in visibleTargets" :key="target.id" class="sync-platform-card" :class="{ connected: accountState(target.id).status === 'connected', selected: selected.includes(target.id) }">
          <div class="sync-card-top"><span class="sync-platform-monogram" :style="{ color: target.color, background: `${target.color}12` }">{{ target.monogram || target.name.slice(0, 1) }}</span><label class="sync-select-label"><input v-model="selected" type="checkbox" :value="target.id" :aria-label="`选择${target.name}`" :disabled="busy || accountState(target.id).status !== 'connected'" /></label></div>
          <h3>{{ target.name }}</h3><span class="sync-auth-status" :class="accountState(target.id).status"><span></span>{{ statusLabel(accountState(target.id).status, target.id) }}</span><span v-if="target.draftScope === 'browser'" class="sync-local-badge">本浏览器草稿</span><p class="sync-account-name">{{ accountState(target.id).account?.title || accountState(target.id).message || '检测后显示当前账号' }}</p><p v-if="target.note" class="sync-platform-note">{{ target.note }}</p><div class="sync-card-links"><a class="sync-home" :href="target.home" target="_blank" rel="noopener noreferrer">{{ accountState(target.id).status === 'connected' ? '打开官方后台' : '打开官网登录' }}<ExternalLink :size="12" /></a><button :disabled="busy" @click="emit('preview', target.id)">排版与复制</button></div>
        </article>
      </div>
      <p v-if="!visibleTargets.length" class="sync-no-match">{{ activeGroup === 'sites' ? '还没有读取到独立网站，可按下方说明连接。' : '没有匹配的平台，可以换个关键词或关闭“只看已登录”。' }}</p>
      <div v-if="activeGroup === 'sites'" class="sync-sites"><strong>自己的博客，也在这里整理</strong><p>WordPress、Typecho、兼容 MetaWeblog 的网站：先在文章同步助手中添加网站并测试连接，再读取到这里。网站密码只在原插件中填写。</p><button class="button secondary small" :disabled="busy || checking || exporting" @click="refreshSites"><RefreshCw :class="{ spin: checking }" :size="13" />读取已配置的网站</button><p>Hexo / Hugo 使用草稿包，包含 Markdown 与图片；下载后放入自己的博客项目中预览。</p><div class="sync-blog-exports"><button class="button secondary small" :disabled="busy || exporting" @click="exportBlog('hexo')">下载 Hexo 草稿包</button><button class="button secondary small" :disabled="busy || exporting" @click="exportBlog('hugo')">下载 Hugo 草稿包</button></div></div>

      <div class="sync-article-summary"><div><span class="sync-field-label">本次文章</span><strong>{{ article.title || '请先填写文章标题' }}</strong><span class="sync-small-note">{{ titleLength }} 字标题 · {{ assets.length }} 张图片 · {{ assets.filter(asset => asset.blob).length }} 张已取得文件</span></div><label class="sync-cover-select"><span class="sync-field-label">封面图 <span>可选</span></span><select v-model="coverId" :disabled="busy" aria-label="同步封面图"><option value="">在官网中补充</option><option v-for="(asset, index) in assets" :key="asset.id" :value="asset.id">图{{ String(index + 1).padStart(2, '0') }} {{ asset.alt || asset.name }}</option></select></label></div>

      <div class="sync-preflight"><span><ShieldCheck :size="15" />保存到草稿，发布前由你在官网核对</span><span><Image :size="15" />已取得的原图随任务交给插件上传</span></div>
      <p v-if="isSourceLayout(article)" class="sync-inline-info"><Info :size="15" />本次使用保留的来源排版。公众号优先沿用；其他平台可能简化样式，请先单个平台测试。</p>
      <p v-if="remoteImages" class="sync-inline-info"><Info :size="15" />{{ remoteImages }} 张图片只有外链，插件会尝试读取并上传；来源不允许时需要补充原图。</p>
      <p v-if="selected.includes('qie')" class="sync-inline-info"><Info :size="15" />企鹅号需要全部原图文件，单次最多 12 张；标题 5–64 字，封面请在官网中补充。</p>
      <p v-if="selected.includes('xiaohongshu')" class="sync-inline-info"><Info :size="15" />小红书会写入本浏览器的长文笔记草稿。请在同一浏览器打开官方草稿箱核对，不保证跨设备同步。</p>
      <p v-if="selected.some(id => id.startsWith('cms_'))" class="sync-inline-info"><Info :size="15" />独立博客使用已上传图片的链接；本地图请先上传到自己的站点，再在图片面板填写可发布链接。</p>
      <p v-if="missingImages" class="sync-inline-warning"><AlertCircle :size="15" />还有 {{ missingImages }} 张图片缺少原图。<button @click="emit('images')">去补充图片</button></p>
      <p v-if="titleWarning" class="sync-inline-warning"><AlertCircle :size="15" />标题超过资讯平台当前参考上限 30 字，建议先调整；不会自动截断标题。</p>
      <p v-if="error" class="sync-error" role="alert"><AlertCircle :size="17" />{{ error }}</p>
      <p v-if="notice" class="sync-notice" role="status"><LoaderCircle v-if="busy" class="spin" :size="16" /><Info v-else :size="16" />{{ notice }}</p>
      <div v-if="duplicateIds.length" class="sync-duplicate-links"><a v-for="id in duplicateIds" :key="id" :href="targetHome(id)" target="_blank" rel="noopener noreferrer">核对{{ targetName(id) }}草稿箱 <ArrowUpRight :size="12" /></a></div>
      <label v-if="history.some(run => run.results.some(result => result.status === 'failed' && !result.userReviewedAt))" class="sync-retry-ack"><input v-model="acknowledgeRetry" type="checkbox" :disabled="busy" />如果重试失败的平台，我已检查官网，确认需要再投递一次。</label>

      <div class="sync-action-row"><span v-if="busy && liveRun">正在处理《{{ liveRun.title }}》，关闭窗口后任务仍会继续。</span><span v-else>已选择 {{ selected.length }} 个平台 · 同步适配由已安装插件执行</span><button class="button primary" :disabled="!canStart" @click="startSync"><LoaderCircle v-if="busy" class="spin" :size="16" /><Send v-else :size="16" />{{ busy ? '正在同步草稿' : '同步到所选草稿箱' }}</button></div>

      <div class="sync-history-header"><h3>本篇同步记录</h3><button class="button text-button small" :disabled="busy" @click="refreshHistory"><RefreshCw :size="13" />刷新记录</button></div>
      <div v-if="!displayedRuns.length" class="sync-empty"><Link2 :size="20" /><span>尚未投递。同步结果与草稿链接会留在这里。</span></div>
      <article v-for="run in displayedRuns" :key="run.id" class="sync-run"><div class="sync-run-header"><span>{{ timeLabel(run.startedAt) }}</span><strong>{{ summary(run) }}</strong></div><div v-for="result in run.results" :key="result.targetId" class="sync-result" :class="result.status"><span class="sync-result-icon"><CheckCheck v-if="result.status === 'saved'" :size="17" /><LoaderCircle v-else-if="['queued','working'].includes(result.status) && busy" class="spin" :size="17" /><AlertCircle v-else :size="17" /></span><div><strong>{{ targetName(result.targetId) }}<span>{{ result.accountName }}</span></strong><p>{{ deliveryLabel(result.status) }} · {{ result.message }}</p></div><a :href="result.draftUrl || targetHome(result.targetId)" target="_blank" rel="noopener noreferrer">{{ result.draftUrl && result.status === 'saved' ? '查看草稿' : '官网核对' }}<ArrowUpRight :size="13" /></a><button v-if="['unknown','review'].includes(result.status) && !busy" class="review-retry-button" @click="reviewCandidate = { runId: run.id, targetId: result.targetId }; reviewConfirmed = false">核对后重试</button></div></article><div v-if="reviewCandidate" class="review-retry-box"><p>请先打开官网，确认这个平台没有本篇完整草稿，再允许重新投递。</p><label><input v-model="reviewConfirmed" type="checkbox" />我已核对官网并确认原任务已结束，需要重新投递</label><button class="button secondary small" :disabled="!reviewConfirmed || busy" @click="allowReviewedRetry">记录核对结果，允许重试</button><button class="button text-button small" @click="reviewCandidate = null">取消</button></div>
      <p class="sync-bottom-note">“插件确认已保存”表示已返回具体草稿地址，或企鹅号已返回带草稿编号的保存回执。小红书本机草稿、仅返回官网入口和独立博客保留“需要官网核对”。最终效果以官网为准；结果不明时请先核对，避免重复投递。</p>
    </section>
  </div>
</template>

<style scoped>
.sync-card-links{display:flex;gap:10px;justify-content:space-between;align-items:center}.sync-card-links>button{font-size:10px;color:#7c9469;padding:2px 0;white-space:nowrap}.sync-card-links>button:hover{text-decoration:underline}

.sync-catalog-heading{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:17px 0 12px;font-size:11px;color:#7d936c}.sync-catalog-heading strong{font-size:13px;font-weight:550}.sync-catalog-heading span{color:#96a58a}.sync-catalog-search{display:flex;gap:13px;align-items:center;margin-bottom:12px}.sync-catalog-search>input{min-width:0;flex:1;width:100%;padding:10px 12px;border:1px solid #dce5d3;border-radius:6px;background:white;outline:none;font-size:12px;color:#607a50}.sync-catalog-search>input:focus{border-color:#9fb78c}.sync-catalog-search label{display:flex;align-items:center;gap:5px;white-space:nowrap;font-size:11px;color:#8b9d7c}.sync-catalog-search input[type=checkbox]{accent-color:#648451}.sync-group-filters{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}.sync-group-filters>button{font-size:10px;color:#879d74;padding:7px 10px;background:#f1f5eb;border:1px solid transparent;border-radius:5px}.sync-group-filters>button.active{background:#e5eedc;border-color:#cddcbd;color:#52743f}.sync-selection-tools{display:flex;align-items:center;gap:13px;font-size:10px;color:#9aa98c;margin-bottom:12px}.sync-selection-tools>span{margin-right:auto}.sync-selection-tools>button{color:#7d9469;padding:3px 0}.sync-selection-tools>button:disabled{opacity:.45}.sync-local-badge{display:inline-block;font-size:9px;color:#aa8b51;background:#f7f0df;padding:3px 5px;border-radius:3px;margin-left:6px}.sync-platform-note{font-size:10px;line-height:1.7;color:#a29779;margin:0 0 12px}.sync-platform-grid{max-height:440px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:2px}.sync-no-match{font-size:11px;color:#a0ad94;padding:15px 0}.sync-sites{background:#f2f6ed;border:1px solid #dfe8d6;border-radius:7px;padding:16px;margin-bottom:20px;color:#8a9d7b;font-size:11px;line-height:1.9}.sync-sites>strong{font-size:13px;font-weight:550;color:#71885e}.sync-sites>p{margin:9px 0}.sync-blog-exports{display:flex;gap:10px;flex-wrap:wrap}@media(max-width:760px){.sync-catalog-search{flex-wrap:wrap;gap:9px}.sync-catalog-search>input{flex-basis:100%}.sync-platform-grid{max-height:330px}.sync-platform-note{padding-right:12px}.sync-selection-tools{gap:9px;font-size:9px}}
.sync-qie-connection{display:flex;align-items:center;gap:8px;padding:11px 3px;color:#a28f68;font-size:11px;line-height:1.8;flex-wrap:wrap}.sync-qie-connection.ready{color:#648b50}.sync-qie-connection a{margin-left:auto;display:inline-flex;align-items:center;gap:4px;color:#728d5c;text-decoration:underline;text-underline-offset:3px}
.sync-modal{width:920px;padding:28px 30px}.sync-modal>header{margin-bottom:20px}.sync-subtitle{font-size:12px;color:#8c9a82;margin-top:9px}.sync-connection{display:flex;align-items:center;gap:13px;padding:17px;background:#f0f4eb;border:1px solid #e0e7d8;border-radius:8px}.sync-connection-icon{display:flex;color:#8a9f78}.sync-connection>div{flex:1}.sync-connection strong{font-weight:550;font-size:13px;color:#5f7950}.sync-connection p{font-size:11px;color:#96a687;line-height:1.8;margin-top:5px}.sync-connection.ready{background:#edf5e9;border-color:#d6e4cc}.sync-connection.missing{background:#f7f3e8;border-color:#eae2cd}.sync-connection.missing strong{color:#a58d54}.sync-connection.missing p{color:#afa07b}.sync-guide-toggle{display:flex;align-items:center;gap:8px;font-size:11px;color:#8c9f7b;margin:12px 0 20px;padding:2px 0}.sync-guide-toggle svg{transition:transform .2s}.sync-guide-toggle .rotated{transform:rotate(180deg)}.sync-guide{background:#f4f6f0;border:1px solid #e5eadf;border-radius:7px;padding:12px 17px;margin-bottom:20px;font-size:11px;line-height:1.9;color:#889a77}.sync-guide ol{padding-left:18px;margin:0 0 7px}.sync-guide a{display:inline-flex;align-items:center;gap:3px;color:#547b44;margin-left:8px;text-decoration:underline;text-underline-offset:3px}.sync-guide p{font-size:10px;color:#9caa8d}.sync-platform-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px;margin-bottom:23px}.sync-platform-card{background:#fff;border:1px solid #e3e9dc;border-radius:8px;padding:16px}.sync-platform-card.connected{border-color:#c5d6b7}.sync-platform-card.selected{border-color:#82a274;box-shadow:0 0 0 1px #82a274;background:#fbfdf8}.sync-card-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}.sync-platform-monogram{display:grid;place-items:center;width:32px;height:32px;border-radius:8px;font-size:17px;font-weight:600}.sync-select-label{display:flex;padding:4px}.sync-select-label input,.sync-retry-ack input{accent-color:#547c47;width:15px;height:15px;margin:0}.sync-platform-card h3{font-size:14px;font-weight:550;color:#5c7050;margin-bottom:10px}.sync-auth-status{display:inline-flex;align-items:center;gap:5px;font-size:10px;color:#a5ae9b}.sync-auth-status>span{width:5px;height:5px;border-radius:50%;background:currentColor}.sync-auth-status.connected{color:#73965e}.sync-auth-status.error,.sync-auth-status.unavailable{color:#b49a62}.sync-account-name{height:36px;overflow:hidden;font-size:11px;line-height:1.7;color:#91a080;margin:8px 0 13px}.sync-home{display:inline-flex;gap:6px;align-items:center;font-size:10px;color:#788e68}.sync-home:hover{text-decoration:underline}.sync-article-summary{display:flex;justify-content:space-between;gap:25px;border:1px solid #e6ebdf;border-radius:8px;background:#fff;padding:17px 18px}.sync-article-summary>div{min-width:0;flex:1}.sync-field-label{display:block;font-size:10px;color:#a3af98;margin-bottom:8px}.sync-field-label>span{font-size:9px;color:#b2bda7;margin-left:5px}.sync-article-summary strong{font-size:13px;color:#6a7d5d;font-weight:550;display:block;line-height:1.7;overflow-wrap:anywhere}.sync-small-note{display:block;font-size:10px;color:#a1ae94;margin-top:7px}.sync-cover-select{max-width:210px;min-width:160px}.sync-cover-select select{width:100%;max-width:210px;border:1px solid #e0e7d8;border-radius:5px;padding:8px;background:#fafcf7;font-size:11px;outline:none}.sync-preflight{display:flex;flex-wrap:wrap;gap:20px;color:#91a281;font-size:10px;margin:15px 0}.sync-preflight>span{display:flex;gap:6px;align-items:center}.sync-inline-info,.sync-inline-warning{display:flex;align-items:flex-start;gap:7px;font-size:11px;line-height:1.8;margin:10px 0;color:#98a589}.sync-inline-warning{color:#ad9563}.sync-inline-info>svg,.sync-inline-warning>svg{flex-shrink:0;margin-top:2px}.sync-inline-warning>button{padding:0;color:#80946c;text-decoration:underline;white-space:nowrap}.sync-error{display:flex;align-items:flex-start;gap:9px;background:#f9f0e7;border:1px solid #ecdecc;border-radius:6px;padding:12px;font-size:12px;line-height:1.8;color:#ac855d;margin:15px 0}.sync-error>svg{flex-shrink:0;margin-top:3px}.sync-notice{display:flex;gap:9px;align-items:center;font-size:12px;line-height:1.8;color:#81996c;margin:12px 0}.sync-duplicate-links{display:flex;gap:17px;flex-wrap:wrap;margin:12px 0}.sync-duplicate-links>a{font-size:11px;color:#81966b;display:inline-flex;gap:4px;align-items:center}.sync-retry-ack{display:flex;align-items:flex-start;gap:8px;font-size:11px;line-height:1.7;color:#a5956d;margin:15px 0}.sync-retry-ack>input{margin-top:2px;flex-shrink:0}.sync-action-row{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:18px 0 24px;border-bottom:1px solid #e2e9d9}.sync-action-row>span{font-size:10px;color:#a1af94;line-height:1.7}.sync-action-row>.button{font-size:12px;padding:12px 19px}.sync-history-header{display:flex;align-items:center;justify-content:space-between;margin-top:21px;margin-bottom:12px}.sync-history-header>h3{font-size:13px;font-weight:550;color:#7e926c}.sync-empty{display:flex;align-items:center;justify-content:center;gap:10px;font-size:11px;color:#adb99f;border:1px dashed #dce5d3;border-radius:7px;padding:27px 15px}.sync-run{background:#fff;border:1px solid #e2e9db;border-radius:7px;margin-bottom:12px;overflow:hidden}.sync-run-header{display:flex;justify-content:space-between;gap:15px;padding:10px 14px;border-bottom:1px solid #eef2e8;background:#f6f8f2;font-size:10px;color:#a1af94}.sync-run-header strong{font-weight:500;color:#91a27f}.sync-result{display:flex;align-items:center;gap:11px;padding:13px 14px;border-bottom:1px solid #edf1e7;color:#b39d70}.sync-result:last-child{border-bottom:0}.sync-result.saved{color:#789a62}.sync-result.working,.sync-result.queued{color:#91a77d}.sync-result-icon{display:flex;flex-shrink:0}.sync-result>div{flex:1;min-width:0}.sync-result strong{display:block;font-size:11px;font-weight:550;color:#7c8e6e}.sync-result strong>span{font-size:10px;font-weight:400;color:#a4b196;margin-left:9px}.sync-result p{font-size:10px;line-height:1.7;color:#a0ac93;margin-top:5px}.sync-result>a{display:flex;align-items:center;gap:4px;flex-shrink:0;font-size:10px;color:#83986e}.sync-bottom-note{font-size:10px;color:#b0bba5;line-height:1.9;margin-top:17px}
@media(max-width:760px){.sync-modal{padding:22px 18px}.sync-connection{flex-wrap:wrap;padding:13px;gap:11px}.sync-connection>.button{margin-left:31px}.sync-connection>div{min-width:180px}.sync-platform-grid{grid-template-columns:1fr;gap:10px}.sync-platform-card{position:relative;padding:14px 15px 12px 60px;min-height:145px}.sync-card-top{position:absolute;left:15px;right:15px;top:15px}.sync-platform-monogram{width:30px;height:30px}.sync-select-label{margin-top:3px}.sync-platform-card h3{margin-top:4px;margin-bottom:8px}.sync-account-name{height:auto;min-height:18px;margin:5px 0 9px;padding-right:12px}.sync-article-summary{display:block;padding:15px}.sync-cover-select{display:block;max-width:none;margin-top:16px}.sync-cover-select select{max-width:none}.sync-preflight{gap:10px}.sync-action-row{display:block}.sync-action-row>.button{width:100%;margin-top:14px}.sync-empty{font-size:10px;padding:23px 12px}.sync-result{gap:8px;padding:12px 10px}.sync-result>div strong>span{display:block;margin:4px 0 0}.sync-result>a{font-size:9px}.sync-result p{font-size:9px}}
.sync-result{flex-wrap:wrap}.review-retry-button{font-size:10px;color:#a18d5e;text-decoration:underline;white-space:nowrap;padding:3px}.review-retry-box{margin:12px 0;padding:14px;border:1px solid #e8dfc8;border-radius:7px;background:#f8f4e8;font-size:11px;color:#a18d5e;line-height:1.8}.review-retry-box>label{display:flex;gap:7px;align-items:flex-start;margin:10px 0}.review-retry-box input{accent-color:#708b59}.review-retry-box>.button{margin-right:10px}</style>
