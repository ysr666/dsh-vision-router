import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFile, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import {
  createFileLogSink,
  installVisionRouterFileLogging,
  normalizeSettingsSaveDiagnostics,
  openLogDirectory,
  resolveVisionRouterLogPaths,
  sanitizeLogText,
} from '../lib/file-logger.js'

test('resolveVisionRouterLogPaths keeps diagnostics under DSH_HOME', () => {
  const root = path.join(path.sep, 'tmp', 'custom-dsh-home')
  const paths = resolveVisionRouterLogPaths(root)
  assert.equal(paths.directory, path.join(root, 'logs', 'vision-router'))
  assert.equal(paths.file, path.join(paths.directory, 'vision-router.log'))
  assert.equal(paths.backup, path.join(paths.directory, 'vision-router.1.log'))
})

test('sanitizeLogText redacts common credential shapes', () => {
  const input = [
    'Authorization: Bearer abcdefghijklmnopqrstuvwxyz',
    'key=sk-proj-abcdefghijklmnopqrstuvwxyz',
    'https://example.test/?api_key=super-secret-value&x=1',
  ].join(' | ')
  const output = sanitizeLogText(input)
  assert.equal(output.includes('abcdefghijklmnopqrstuvwxyz'), false)
  assert.equal(output.includes('super-secret-value'), false)
  assert.match(output, /\[REDACTED/)
})

test('quoted credential fields are redacted before diagnostics and log formatting', async () => {
  const { redactDiagnosticText, redactCredentialShapes } = await import('../lib/diagnostic-redaction.js')
  // Generate the non-secret test corpus at runtime; no credential-looking
  // value is stored in a literal. The actual redaction cases remain identical.
  const secret = ['synthetic', 'opaque', 'credential'].join('-')
  const assignment = (field, value) => `${field}=${JSON.stringify(value)}`
  const whitespace = secret + ' with whitespace'
  const corpus = [
    JSON.stringify({ apiKey: secret, safe: 'visible' }),
    JSON.stringify({ Authorization: `Custom ${secret}`, safe: 'visible' }),
    JSON.stringify({ password: `${secret} "escaped" tail`, safe: 'visible' }),
    ['{ ', 'apiKey', ": '", secret, "\\' escaped tail', safe: 'visible' }"].join(''),
    assignment('token', whitespace) + ', safe=visible',
    'https://example.test/?' + assignment('token', whitespace) + '&safe=visible',
    'https://example.test/?' + assignment('key', whitespace) + '&safe=visible',
    JSON.stringify({ 'X-Api-Key': secret, safe: 'visible' }),
    JSON.stringify({ Cookie: `sid=${secret}; secondary=opaque-cookie`, safe: 'visible' }),
    JSON.stringify({ accessToken: secret, refreshToken: secret, safe: 'visible' }),
  ]
  for (const redact of [redactCredentialShapes, redactDiagnosticText, sanitizeLogText]) {
    for (const sample of corpus) {
      const result = redact(sample)
      assert.equal(result.includes(secret), false, 'quoted credential must be hidden')
      assert.equal(result.includes('escaped tail'), false)
      assert.equal(result.includes('with whitespace'), false)
      assert.equal(result.includes('opaque-cookie'), false)
      assert.equal(result.includes('visible'), true, 'unrelated diagnostic survives')
    }
    assert.equal(redact(assignment('password',secret+' incomplete').slice(0,-1)).includes(secret), false)
    const harmless = 'myApiKey' + ': ' + JSON.stringify('public field description')
    assert.equal(redact(harmless), harmless)
  }
  assert.deepEqual(JSON.parse(redactCredentialShapes(corpus[0])), { apiKey: '[REDACTED]', safe: 'visible' })

  const output = []
  const sink = createFileLogSink({ file: '/synthetic/log', backup: '/synthetic/backup', fsOps: {
    mkdir: async () => {}, stat: async () => ({ size: 0 }),
    appendFile: async (_file, line) => output.push(line),
  } })
  await sink.write('warn', ['provider failed %j', { apiKey: secret, safe: 'visible' }])
  await sink.write('warn', ['provider failed %o', { password: secret, safe: 'visible' }])
  assert.equal(output.length, 2)
  assert.equal(output.every(line => !line.includes(secret) && line.includes('visible')), true)
})

test('settings-save diagnostics are bounded, single-line, and redacted', () => {
  const oversized = Array.from({ length: 20 }, (_value, index) => ({
    field: `field-${index}-` + 'x'.repeat(100),
    operation: 'set',
    reason: 'readback-mismatch',
    detail: 'y'.repeat(500),
  }))
  const diagnostics = normalizeSettingsSaveDiagnostics({
    failures: [
      {
        field: 'extraVisionModels\nforged',
        operation: 'set',
        reason: 'readback-mismatch',
        detail: 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz\u0000\u001b\u0085\u2028second line',
      },
      null,
      { field: '', operation: 'unset', reason: 'write-error', detail: 'ignored' },
      ...oversized,
    ],
  })
  assert.deepEqual(diagnostics.slice(0, 1).map(({ field, operation, reason }) => ({ field, operation, reason })), [{
    field: 'extraVisionModels forged',
    operation: 'set',
    reason: 'readback-mismatch',
  }])
  assert.equal(diagnostics[0].detail.includes('abcdefghijklmnopqrstuvwxyz'), false)
  assert.doesNotMatch(diagnostics[0].detail, /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/)
  assert.equal(diagnostics.length, 14)
  assert.equal(diagnostics.every(({ field, detail }) => field.length <= 80 && detail.length <= 400), true)

  const exactlyBounded = normalizeSettingsSaveDiagnostics({ failures: oversized })
  assert.equal(exactlyBounded.length, 16)
  assert.equal(exactlyBounded.every(({ field, detail }) => field.length === 80 && detail.length === 400), true)
})

test('settings-save diagnostic route enforces request boundaries and writes the plugin log', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-client-log-'))
  const routes = new Map()
  const hostLogs = []
  const ctx = {
    logger: {
      info(...args) { hostLogs.push(['info', ...args]) },
      warn(...args) { hostLogs.push(['warn', ...args]) },
    },
    inject(_services, install) {
      install({
        webServer: {
          register(route) {
            routes.set(route.path, route.handler)
            return () => routes.delete(route.path)
          },
        },
        effect(effect) { return effect() },
      })
    },
  }
  const response = () => ({
    status: undefined,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name] = value },
    writeHead(status, headers) {
      this.status = status
      Object.assign(this.headers, headers)
    },
    end(body) { this.body = String(body ?? '') },
  })
  const request = (method, body = '', headers = {}) => {
    const req = Readable.from(body === '' ? [] : [body])
    req.method = method
    req.headers = headers
    return req
  }

  try {
    const installed = installVisionRouterFileLogging(ctx, { dshHome: root })
    const handler = routes.get('/_dsh/vision-router/settings-save-diagnostics')
    assert.equal(typeof handler, 'function')

    let res = response()
    await handler(request('GET'), res)
    assert.equal(res.status, 405)

    res = response()
    await handler(request('POST', '{}', {
      host: 'localhost:3000',
      origin: 'https://attacker.test',
      'sec-fetch-site': 'cross-site',
    }), res)
    assert.equal(res.status, 403)

    res = response()
    await handler(request('POST', 'x'.repeat(17 * 1024)), res)
    assert.equal(res.status, 413)

    res = response()
    await handler(request('POST', '{'), res)
    assert.equal(res.status, 400)

    res = response()
    await handler(request('POST', JSON.stringify({ failures: [{
      field: 'providers',
      operation: 'set',
      reason: 'readback-mismatch',
      detail: 'Bearer abcdefghijklmnopqrstuvwxyz',
    }] }), {
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'same-origin',
    }), res)
    assert.equal(res.status, 200)
    assert.deepEqual(JSON.parse(res.body), { ok: true, count: 1 })

    await installed.sink.flush()
    const log = await readFile(installed.file, 'utf8')
    assert.match(log, /settings save failed field=providers operation=set reason=readback-mismatch/)
    assert.equal(log.includes('abcdefghijklmnopqrstuvwxyz'), false)
    assert.equal(JSON.stringify(hostLogs).includes('abcdefghijklmnopqrstuvwxyz'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('file log sink writes formatted diagnostics and rotates bounded logs', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-log-'))
  const file = path.join(root, 'vision-router.log')
  const backup = path.join(root, 'vision-router.1.log')
  try {
    const sink = createFileLogSink({ file, backup, maxBytes: 120 })
    await sink.write('info', ['vision-router: first %s', 'message'])
    await sink.write('warn', ['vision-router: secret Bearer abcdefghijklmnopqrstuvwxyz'])
    await sink.write('error', ['vision-router: final message that forces bounded rotation'])
    await sink.flush()

    const current = await readFile(file, 'utf8')
    const previous = await readFile(backup, 'utf8')
    assert.match(current, /\[ERROR\].*final message/)
    assert.equal((current + previous).includes('abcdefghijklmnopqrstuvwxyz'), false)
    assert.match(previous, /vision-router:/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('openLogDirectory uses the native file manager on macOS, Windows, and Linux', async () => {
  const calls = []
  const exec = async (...args) => calls.push(args)
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-open-'))
  try {
    await openLogDirectory(root, { platform: 'darwin', exec })
    await openLogDirectory(root, { platform: 'win32', exec })
    await openLogDirectory(root, { platform: 'linux', exec })
    assert.deepEqual(calls.map(([command, args]) => [command, args]), [
      ['open', [root]],
      ['explorer.exe', [root]],
      ['xdg-open', [root]],
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('openLogDirectory accepts a numeric explorer relay exit code on Windows', async () => {
  const calls = []
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-open-win-exit-'))
  const exec = async (...args) => {
    calls.push(args)
    const error = new Error('Command failed: explorer.exe')
    error.code = 1
    throw error
  }
  try {
    await assert.doesNotReject(openLogDirectory(root, { platform: 'win32', exec }))
    assert.deepEqual(calls.map(([command, args]) => [command, args]), [
      ['explorer.exe', [root]],
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('openLogDirectory falls back without a command shell for a Windows spawn-level failure', async () => {
  const calls = []
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-open-win-fallback-'))
  const exec = async (...args) => {
    calls.push(args)
    if (args[0] === 'explorer.exe') {
      const error = new Error('spawn explorer.exe ENOENT')
      error.code = 'ENOENT'
      throw error
    }
  }
  try {
    await openLogDirectory(root, { platform: 'win32', exec })
    assert.deepEqual(calls.map(([command, args]) => [command, args]), [
      ['explorer.exe', [root]],
      ['rundll32.exe', ['url.dll,FileProtocolHandler', root]],
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('openLogDirectory reports both Windows launch failures when fallback also fails', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-open-win-fail-'))
  const exec = async (command) => {
    const error = new Error(`failed ${command}`)
    error.code = command === 'explorer.exe' ? 'ENOENT' : 'EACCES'
    throw error
  }
  try {
    await assert.rejects(
      openLogDirectory(root, { platform: 'win32', exec }),
      (error) => {
        assert.equal(error.code, 'OPEN_LOG_DIRECTORY_FAILED')
        assert.equal(error.explorer?.code, 'ENOENT')
        assert.equal(error.fallback?.code, 'EACCES')
        assert.match(error.message, /explorer\.exe spawn failed \(ENOENT\); rundll32 fallback failed \(EACCES\)/)
        return true
      },
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('openLogDirectory keeps native nonzero failures strict on macOS and Linux', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-open-unix-fail-'))
  const exec = async (command) => {
    const error = new Error(`failed ${command}`)
    error.code = 1
    throw error
  }
  try {
    await assert.rejects(openLogDirectory(root, { platform: 'darwin', exec }), { code: 1 })
    await assert.rejects(openLogDirectory(root, { platform: 'linux', exec }), { code: 1 })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})


test('file log sink recovers after a transient write failure instead of staying permanently disabled', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-log-recover-'))
  const file = path.join(root, 'vision-router.log')
  const backup = path.join(root, 'vision-router.1.log')
  let clock = 1_000
  let appendAttempts = 0
  const reported = []
  const fsOps = {
    mkdir,
    rename,
    rm,
    stat,
    async appendFile(...args) {
      appendAttempts += 1
      if (appendAttempts === 1) {
        const error = new Error('temporary mount race')
        error.code = 'EBUSY'
        throw error
      }
      return appendFile(...args)
    },
  }
  try {
    const sink = createFileLogSink({
      file,
      backup,
      retryBaseMs: 100,
      retryMaxMs: 100,
      now: () => clock,
      fsOps,
      onError: (error) => reported.push(error.message),
    })
    await sink.write('info', ['first write races the mount'])
    assert.equal(sink.disabled, true)
    assert.equal(appendAttempts, 1)
    assert.deepEqual(reported, ['temporary mount race'])

    // Calls inside the cooldown are cheap and do not hammer a broken disk.
    await sink.write('info', ['still cooling down'])
    assert.equal(appendAttempts, 1)

    clock += 100
    await sink.write('info', ['recovered write'])
    await sink.flush()
    assert.equal(sink.disabled, false)
    assert.equal(appendAttempts, 2)
    assert.match(await readFile(file, 'utf8'), /recovered write/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('file logging installation cache expires with the plugin fiber so routes remount on reload', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-log-lifecycle-'))
  let routes = new Map()
  let pluginCleanups = []
  let serviceCleanups = []
  const makeEffect = (bucket) => (effect) => {
    const cleanup = effect()
    if (typeof cleanup === 'function') bucket.push(cleanup)
    return cleanup
  }
  const ctx = {
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    effect: makeEffect(pluginCleanups),
    inject(_deps, install) {
      install({
        webServer: {
          register(spec) {
            routes.set(spec.path, spec)
            return () => {
              if (routes.get(spec.path) === spec) routes.delete(spec.path)
            }
          },
        },
        effect: makeEffect(serviceCleanups),
      })
    },
  }
  const dispose = async (bucket) => {
    for (const cleanup of bucket.splice(0).reverse()) await cleanup()
  }
  try {
    const first = installVisionRouterFileLogging(ctx, { dshHome: root })
    const duplicate = installVisionRouterFileLogging(ctx, { dshHome: root })
    assert.equal(duplicate, first)
    assert.equal(routes.has('/_dsh/vision-router/logs'), true)
    await first.sink.flush()

    await dispose(serviceCleanups)
    await dispose(pluginCleanups)
    assert.equal(routes.has('/_dsh/vision-router/logs'), false)

    // Same Cordis context object, new plugin-fiber activation.
    routes = new Map()
    pluginCleanups = []
    serviceCleanups = []
    const second = installVisionRouterFileLogging(ctx, { dshHome: root })
    assert.notEqual(second, first)
    assert.equal(routes.has('/_dsh/vision-router/logs'), true)
    await second.sink.flush()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})


test('file logger lifecycle cleanup awaits its admitted write queue before replacement', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-log-drain-'))
  let releaseAppend
  let appendStarted
  const appendStartedPromise = new Promise((resolve) => { appendStarted = resolve })
  let pluginCleanup
  const ctx = {
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    effect(factory) { pluginCleanup = factory(); return pluginCleanup },
    inject() {},
  }
  try {
    const installed = installVisionRouterFileLogging(ctx, {
      dshHome: root,
      fsOps: {
        async mkdir() {},
        async stat() { const error = new Error('missing'); error.code = 'ENOENT'; throw error },
        async rm() {},
        async rename() {},
        async appendFile() {
          if (typeof releaseAppend !== 'function') {
            appendStarted()
            await new Promise((resolve) => { releaseAppend = resolve })
          }
        },
      },
    })
    installed.logger.info('blocked lifecycle write')
    await appendStartedPromise
    const cleanup = pluginCleanup()
    assert.equal(typeof cleanup?.then, 'function')
    let settled = false
    cleanup.then(() => { settled = true })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(settled, false, 'replacement generation must wait for the old sink queue')
    releaseAppend()
    await cleanup
  } finally {
    releaseAppend?.()
    await rm(root, { recursive: true, force: true })
  }
})

test('file logger rejects an unowned generation before publishing diagnostics routes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'vision-router-log-unowned-'))
  let injectCalls = 0
  const ctx = {
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    effect() { throw new Error('inactive fiber') },
    inject() { injectCalls += 1 },
  }
  try {
    assert.throws(
      () => installVisionRouterFileLogging(ctx, { dshHome: root }),
      /inactive fiber/,
    )
    assert.equal(injectCalls, 0, 'route injection must not run after lifecycle ownership is rejected')
    assert.throws(
      () => installVisionRouterFileLogging(ctx, { dshHome: root }),
      /inactive fiber/,
      'a rejected generation must not remain memoized',
    )
    assert.equal(injectCalls, 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
