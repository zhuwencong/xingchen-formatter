import { openDB } from 'idb'
import type { DeliveryResult, SyncRun } from './types'
import { redactDraftUrl, syncTargets } from './targets'
import { savedSiteTargets } from './sites'

// Separate DB avoids blocking existing article tabs during a schema upgrade.
const database = () => openDB('xingchen-sync-v1', 1, { upgrade(db) { db.createObjectStore('runs', { keyPath: 'id' }) } })

export async function saveSyncRun(run: SyncRun): Promise<void> {
  const db = await database()
  try {
    const clean: SyncRun = { ...run, results: run.results.map(result => ({ ...result, ...(result.draftUrl ? { draftUrl: redactDraftUrl(result.draftUrl) } : {}) })) }
    await db.put('runs', clean)
    const all: SyncRun[] = await db.getAll('runs')
    const excess = all.sort((a, b) => b.startedAt - a.startedAt).slice(60)
    if (excess.length) {
      const transaction = db.transaction('runs', 'readwrite')
      await Promise.all(excess.map(item => transaction.store.delete(item.id)))
      await transaction.done
    }
  } finally { db.close() }
}

/** One IDB transaction reserves the run across all tabs before external submission. */
export async function reserveSyncRun(run: SyncRun): Promise<void> {
  const db = await database()
  try {
    const transaction = db.transaction('runs', 'readwrite')
    const rows: SyncRun[] = await transaction.store.getAll()
    const active = rows.some(row => Date.now() - Math.max(row.startedAt, ...row.results.map(result => result.updatedAt)) < 12 * 60 * 1000 && row.results.some(result => ['queued', 'working'].includes(result.status)))
    const repeated = run.results.some(result => existingDelivery(rows.filter(row => row.articleId === run.articleId), result.fingerprint || run.fingerprint, result.accountId, result.targetId))
    if (active || repeated) {
      await transaction.done
      throw new Error(active ? '另一条同步任务仍在处理，请先查看插件与同步记录。' : '检测到相同版本已经投递，请先核对既有草稿。')
    }
    await transaction.store.add(run)
    await transaction.done
  } finally { db.close() }
}

export async function recentSyncRuns(articleId: string): Promise<SyncRun[]> {
  const db = await database()
  try {
    const rows: SyncRun[] = await db.getAll('runs')
    const targets = [...syncTargets, ...savedSiteTargets()]
    return rows.filter(row => row.articleId === articleId).sort((a, b) => b.startedAt - a.startedAt).map(row => ({
      ...row,
      results: row.results.filter(result => targets.some(target => target.id === result.targetId)).map(result => ['queued', 'working'].includes(result.status) ? { ...result, status: 'unknown' as const, message: '页面曾中断，不能确认最终结果，请先检查插件和官网草稿箱。' } : result),
    }))
  } finally { db.close() }
}

export function existingDelivery(runs: SyncRun[], fingerprint: string, accountId: string, targetId: string): DeliveryResult | undefined {
  return runs.flatMap(run => run.results.filter(result => (result.fingerprint || run.fingerprint) === fingerprint)).find(result => result.accountId === accountId && result.targetId === targetId && ['saved', 'review', 'unknown', 'working', 'queued'].includes(result.status))
}
