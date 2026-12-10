import 'fake-indexeddb/auto'
import { Blob } from 'node:buffer'
import { webcrypto } from 'node:crypto'
Object.defineProperty(globalThis, 'Blob', { value: Blob, writable: true })
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
