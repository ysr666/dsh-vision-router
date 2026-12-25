import { randomBytes } from 'node:crypto'
import { isLocalUiRequest } from './web-capability-boundary.js'
import { mutateOptionalOcr, optionalOcrStatus } from './optional-ocr-engines.js'

export const OPTIONAL_OCR_ROUTE = '/_dsh/vision-router/local-ocr'
const MAX_BUNDLE_BYTES = 64 * 1024 * 1024
function respond(res, status, data) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(data))
}
async function archiveFromRequest(req) {
  const len = req.headers?.['content-length']
  if (len !== undefined && (!/^\d+$/.test(String(len)) || Number(len) > MAX_BUNDLE_BYTES))
    throw Error('bundle too large')
  if (String(req.headers?.['content-type'] ?? '').split(';')[0].trim() !== 'application/octet-stream')
    throw Error('expected a single binary OCR archive')
  const blocks = []
  let length = 0
  for await (const part of req) {
    length += part.length
    if (length > MAX_BUNDLE_BYTES) throw Error('bundle too large')
    blocks.push(part)
  }
  if (length < 128) throw Error('missing OCR bundle')
  return Buffer.concat(blocks, length)
}
export function installOptionalOcrRoutes(ctx, {
  statusReader = optionalOcrStatus,
  mutate = mutateOptionalOcr,
  tokenFactory = () => randomBytes(24).toString('base64url'),
} = {}) {
  if (!ctx || typeof ctx.inject !== 'function') return
  let token = tokenFactory()
  let inFlight = false
  let activeDownload
  // Only this operation owns the observer; late callbacks from an old operation
  // cannot replace current state. Never expose URLs, tokens or exception text.
  function snapshotProgress() { return activeDownload?.progress ?? null }
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: OPTIONAL_OCR_ROUTE,
      handler: async (req, res) => {
        if (!isLocalUiRequest(req)) return respond(res, 403, { ok: false, error: 'local DSH UI required' })
        if (req.method === 'GET') {
          try {
            if (new URL(req.url, 'http://localhost').searchParams.get('progress') === '1')
              return respond(res, 200, { ok: true, busy: inFlight, progress: snapshotProgress() })
            const state = await statusReader()
            return respond(res, 200, { ...state, busy: inFlight || state.busy === true, progress: snapshotProgress(), token })
          } catch {
            return respond(res, 500, { ok: false, error: 'local OCR status unavailable' })
          }
        }
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'GET, POST')
          return respond(res, 405, { ok: false, error: 'method not allowed' })
        }
        const fetchSite = String(req.headers?.['sec-fetch-site'] ?? '')
        if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none')
          return respond(res, 403, { ok: false, error: 'cross-origin OCR operation rejected' })
        if (String(req.headers?.['x-dsh-vision-router-ocr-token'] ?? '') !== token || !token)
          return respond(res, 403, { ok: false, error: 'invalid OCR operation token' })
        let url
        try { url = new URL(req.url, 'http://localhost') }
        catch { return respond(res, 400, { ok: false, error: 'invalid request' }) }
        const engine = url.searchParams.get('engine')
        const action = url.searchParams.get('action')
        if (!['tesseract', 'ppocrv6'].includes(engine) || !['install', 'uninstall', 'download'].includes(action) || (action === 'download' && engine !== 'ppocrv6'))
          return respond(res, 400, { ok: false, error: 'unsupported OCR operation' })
        if (inFlight) return respond(res, 409, { ok: false, error: 'OCR installation already running' })
        inFlight = true
        const download = action === 'download' ? { progress: null } : undefined
        activeDownload = download
        const onProgress = value => {
          if (!download || activeDownload !== download) return
          if (value?.phase === 'downloading' && ['registry', 'mirror'].includes(value.source) &&
              Number.isSafeInteger(value.receivedBytes) && Number.isSafeInteger(value.totalBytes) &&
              value.totalBytes > 0 && value.totalBytes <= 64 * 1024 * 1024 &&
              value.receivedBytes >= 0 && value.receivedBytes <= value.totalBytes) {
            download.progress = { phase: 'downloading', source: value.source, receivedBytes: value.receivedBytes, totalBytes: value.totalBytes }
          } else if (['verifying', 'installing'].includes(value?.phase)) {
            download.progress = { phase: value.phase }
          }
        }
        try {
          const archive = engine === 'ppocrv6' && action === 'install'
            ? await archiveFromRequest(req) : undefined
          const result = await mutate({ engine, action, archive, ...(download ? { onProgress } : {}) })
          token = tokenFactory()
          return respond(res, 200, result)
        } catch (error) {
          // Return a fixed diagnostic rather than leaking fetch causes, URLs,
          // credentials or arbitrary exception text from a network failure.
          if (action === 'download' && (
            error?.code === 'NATIVE_OCR_DOWNLOAD_NETWORK' ||
            error?.name === 'TimeoutError' || error?.name === 'AbortError'
          )) {
            const timedOut = error?.name === 'TimeoutError' || /timed out/i.test(String(error?.message ?? ''))
            return respond(res, 409, {
              ok: false,
              code: timedOut ? 'OCR_DOWNLOAD_TIMEOUT' : 'OCR_DOWNLOAD_NETWORK',
              error: (timedOut ? 'PP-OCRv6 download timed out.' : 'PP-OCRv6 network download failed.') +
                ' Retry or use the trusted offline archive import.',
            })
          }
          const message = String(error?.message ?? '')
          const expected = /(?:missing|not installed|already exists|unavailable|busy|invalid|integrity|unsupported|untrusted|not approved|too large|OCR bundle|unowned|refusing|timed out|failed|mismatch)/i.test(message)
          return respond(res, expected ? 409 : 500, {
            ok: false, error: expected ? message.slice(0, 240) : 'local OCR management failed',
          })
        } finally { activeDownload = undefined; inFlight = false }
      },
    }), 'vision-router: optional local OCR manager')
  })
}
