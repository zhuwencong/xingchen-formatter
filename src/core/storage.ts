import { openDB } from 'idb'
import type { ArticleDraft } from '../types'
import { canonicalDocument } from './editor'

let connection: ReturnType<typeof openDB> | undefined
const dbPromise = () => {
  connection ??= openDB('xingchen-formatter-v1', 1, {
    upgrade(db) { db.createObjectStore('drafts', { keyPath: 'id' }) },
  }).catch(error => { connection = undefined; throw error })
  return connection
}

export function draftSnapshot(draft: ArticleDraft): ArticleDraft {
  return {
    ...JSON.parse(JSON.stringify({ ...draft, assets: [] })),
    document: canonicalDocument(draft.document),
    assets: draft.assets.map(asset => ({ id: asset.id, name: asset.name, alt: asset.alt, originalSrc: asset.originalSrc, ...(asset.publishedSrc ? { publishedSrc: asset.publishedSrc } : {}), status: asset.status, ...(asset.blob ? { blob: asset.blob } : {}), ...(asset.error ? { error: asset.error } : {}) })),
  }
}

export async function saveDraft(draft: ArticleDraft): Promise<void> {
  const db = await dbPromise()
  await db.put('drafts', draftSnapshot(draft))
}

export async function loadDraft(id: string): Promise<ArticleDraft | undefined> {
  const db = await dbPromise()
  return db.get('drafts', id)
}

export async function listDrafts(): Promise<ArticleDraft[]> {
  const db = await dbPromise()
  const result: ArticleDraft[] = await db.getAll('drafts')
  return result.sort((a, b) => b.updatedAt - a.updatedAt)
}
