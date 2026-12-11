import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { resolveDshHome } from './dsh-home.js'
import { CAPABILITY_BENCHMARK_SUITE_REVISION } from './vision-capability-benchmark.js'

const CACHE_VERSION = 2
const MAX_ENTRIES = 128

function cleanText(value, max = 256) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : ''
}

function cleanVerdict(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  if (value.state !== 'unsupported' || value.hostMode !== 'native-image') return undefined
  if (Number(value.suiteRevision) !== CAPABILITY_BENCHMARK_SUITE_REVISION) return undefined
  const fingerprint = cleanText(value.fingerprint, 64)
  if (!/^ep2_[0-9a-f]{32}$/.test(fingerprint)) return undefined
  const key = cleanText(value.key)
  const provider = cleanText(value.provider)
  const model = cleanText(value.model)
  const measuredAt = Number(value.measuredAt)
  if (!key || !provider || !model || !Number.isFinite(measuredAt) || measuredAt <= 0) return undefined
  return {
    fingerprint,
    key,
    provider,
    model,
    state: 'unsupported',
    hostMode: 'native-image',
    reason: 'provider-rejected-image',
    measuredAt,
    suiteRevision: CAPABILITY_BENCHMARK_SUITE_REVISION,
  }
}

export function imageInputVerdictCachePath(dshHome = resolveDshHome()) {
  return path.join(dshHome, 'cache', 'vision-router', 'image-input-verdicts.json')
}

function selectRetainedVerdicts(values, maxEntries = MAX_ENTRIES) {
  const seen = new Set()
  return [...values]
    .map(cleanVerdict)
    .filter(Boolean)
    .sort((a, b) => b.measuredAt - a.measuredAt || a.fingerprint.localeCompare(b.fingerprint))
    .filter((item) => {
      if (seen.has(item.fingerprint)) return false
      seen.add(item.fingerprint)
      return true
    })
    .slice(0, maxEntries)
}

function retainedVerdictMap(values, maxEntries = MAX_ENTRIES) {
  return new Map(selectRetainedVerdicts(values, maxEntries).map((item) => [item.fingerprint, item]))
}

async function load(file, fsOps) {
  try {
    const raw = await fsOps.readFile(file, 'utf8')
    const body = JSON.parse(raw)
    if (!body || body.version !== CACHE_VERSION || !Array.isArray(body.verdicts)) return new Map()
    return retainedVerdictMap(body.verdicts)
  } catch (error) {
    if (error?.code === 'ENOENT') return new Map()
    return new Map()
  }
}

async function save(file, records, fsOps) {
  const temporary = `${file}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`
  const verdicts = selectRetainedVerdicts(records.values())
  await fsOps.mkdir(path.dirname(file), { recursive: true })
  try {
    await fsOps.writeFile(temporary, JSON.stringify({ version: CACHE_VERSION, verdicts }), { encoding: 'utf8', mode: 0o600 })
    // Windows antivirus/indexing and concurrent writers can temporarily lock
    // an existing destination during replace. Keep the unique temporary file
    // and retry only transient filesystem errors; never unlink the destination.
    const delays = [5, 10, 20, 40, 80, 160]
    for (let attempt = 0; ; attempt += 1) {
      try {
        await fsOps.rename(temporary, file)
        break
      } catch (error) {
        if (!['EACCES', 'EBUSY', 'EPERM'].includes(error?.code) || attempt >= delays.length) {
          throw error
        }
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]))
      }
    }
  } catch (error) {
    // On a permanent error, don't accumulate orphaned cache snapshots.
    try { await fsOps.rm(temporary, { force: true }) } catch {}
    throw error
  }
}

export function createImageInputVerdictStore(options = {}) {
  const file = options.cacheFile ?? imageInputVerdictCachePath(options.dshHome)
  const fsOps = {
    readFile: options.fsOps?.readFile ?? readFile,
    mkdir: options.fsOps?.mkdir ?? mkdir,
    writeFile: options.fsOps?.writeFile ?? writeFile,
    rename: options.fsOps?.rename ?? rename,
    rm: options.fsOps?.rm ?? rm,
  }
  const logger = options.logger
  let records = new Map()
  let saveTail = Promise.resolve()
  const ready = load(file, fsOps).then((loaded) => { records = loaded })

  const persist = () => {
    saveTail = saveTail
      .then(() => save(file, records, fsOps))
      .catch((error) => logger?.warn?.('vision-router: image input verdict cache write failed: %s', cleanText(error?.message ?? error, 240)))
    return saveTail
  }

  return {
    file,
    async get(fingerprint) {
      await ready
      return records.get(String(fingerprint ?? ''))
    },
    async markUnsupported({ fingerprint, key, provider, model, hostMode, measuredAt = Date.now() } = {}) {
      await ready
      const clean = cleanVerdict({
        fingerprint,
        key,
        provider,
        model,
        state: 'unsupported',
        hostMode,
        measuredAt,
        suiteRevision: CAPABILITY_BENCHMARK_SUITE_REVISION,
      })
      if (!clean) return undefined
      records.set(clean.fingerprint, clean)
      records = retainedVerdictMap(records.values())
      await persist()
      return records.get(clean.fingerprint)
    },
    async clear(fingerprint) {
      await ready
      const removed = records.delete(String(fingerprint ?? ''))
      if (removed) await persist()
      return removed
    },
    async list() {
      await ready
      return [...records.values()].sort((a, b) => b.measuredAt - a.measuredAt)
    },
    async flush() {
      await ready
      await saveTail
    },
  }
}
