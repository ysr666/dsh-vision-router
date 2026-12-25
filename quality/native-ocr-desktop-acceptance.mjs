// Maintainer-only exact-stage Desktop acceptance. The fixture run changes
// only a disposable package; the public run uses the unmodified built package.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, dirname, resolve, parse } from 'node:path'
import { pathToFileURL } from 'node:url'
import { decodeBmp, replaceOnce, assertExactStagedArchive, replaceScratchCatalog, replaceScratchWorkerPin } from './native-ocr-staged-acceptance.mjs'
import { candidates } from './native-ocr-release-stage.mjs'
import { APPROVED_NATIVE_OCR_ARCHIVES } from '../src/lib/native-ocr-download.js'
import { EXPERIMENTAL_OCR_BINARY_SHA256 } from '../src/lib/native-ocr-canary.js'
import { assertNativePromotionState } from './native-ocr-staged-acceptance.mjs'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const json = path => JSON.parse(readFileSync(path, 'utf8'))
const target = process.platform + '-' + process.arch

export function prepareExactDesktopOcr({ source, root, home, stage, bmp, expected, publicRegistry = process.env.DVR_NATIVE_OCR_PUBLIC_REGISTRY === '1' }) {
  assert.ok(candidates[target] && bmp && expected, 'exact native Desktop fixture required')
  const info = json(join(stage, 'staging-evidence.json'))
  const audit = json(join(stage, 'archive-audit-evidence.json'))
  const acceptance = json(join(stage, 'acceptance-evidence.json'))
  assert.equal(info.target, target)
  assert.equal(info.workerSha256, candidates[target].workerSha256)
  assert.equal(info.archive.name, 'ppocrv6-small-' + target + '.tar.gz')
  assertExactStagedArchive(target, info.archive)
  assert.equal(info.distributionReady, false)
  assert.equal(info.ownerPublicationAuthorized, false)
  assert.equal(audit.identityVerified, true)
  assert.equal(audit.archiveSha256, info.archive.sha256)
  assert.equal(acceptance.archiveSha256, info.archive.sha256)
  assert.equal(acceptance.workerSha256, info.workerSha256)
  assert.equal(acceptance.npmSha256, info.npm.entry.npmSha256)
  assert.equal(acceptance.npmBytes, info.npm.entry.npmBytes)
  assert.equal(acceptance.realInstaller, true)
  const archive = resolve(stage, info.archive.name)
  const bytes = readFileSync(archive)
  assert.equal(bytes.length, info.archive.bytes)
  assert.equal(hash(bytes), info.archive.sha256)
  assert.equal(info.npm.target,target)
  assert.equal(info.npm.filename,'dsh-vision-router-ocr-'+target+'-0.0.0-staging.tgz')
  assert.equal(info.npm.entry.url,'https://registry.npmjs.org/dsh-vision-router-ocr-'+target+'/-/'+info.npm.filename)
  assert.equal(info.npm.entry.bytes, info.archive.bytes)
  assert.equal(info.npm.entry.sha256, info.archive.sha256)
  const npmPath=resolve(stage,info.npm.filename)
  const npmBytes=readFileSync(npmPath)
  assert.equal(npmBytes.length,info.npm.entry.npmBytes)
  assert.equal(hash(npmBytes),info.npm.entry.npmSha256)
  const copied = join(root, 'native-ocr-package')
  mkdirSync(copied)
  const pkg = json(join(source, 'package.json'))
  // The manifest contains literal inclusions and exclusions; mirror both in
  // the disposable fixture, rather than treating negated entries as filenames.
  for (const name of ['package.json', ...pkg.files.filter(name => !name.startsWith('!'))]) {
    const from = join(source, name), to = join(copied, name)
    assert.ok(existsSync(from), 'missing built package input ' + name)
    mkdirSync(dirname(to), { recursive: true })
    cpSync(from, to, { recursive: true })
  }
  for (const entry of pkg.files.filter(name => name.startsWith('!'))) {
    const name = entry.slice(1)
    assert.match(name, /^lib\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.js$/, 'unsupported fixture package exclusion')
    rmSync(join(copied, name), { force: true })
    assert.equal(existsSync(join(copied, name)), false, 'excluded module copied into fixture')
  }
  const canary = join(copied, 'lib/native-ocr-canary.js')
  const catalog = join(copied, 'lib/native-ocr-download.js')
  const mode = join(root, 'ocr-payload-mode.txt')
  const requests = join(root, 'ocr-requests.txt')
  const release = join(root, 'ocr-release.txt')
  writeFileSync(mode, 'corrupt')
  writeFileSync(requests, '')
  writeFileSync(release, '')
  const pinSource = readFileSync(canary, 'utf8')
  const original = readFileSync(catalog, 'utf8')
  if (publicRegistry) {
    assert.equal(assertNativePromotionState(APPROVED_NATIVE_OCR_ARCHIVES, EXPERIMENTAL_OCR_BINARY_SHA256, candidates), 'promoted')
    const entry = APPROVED_NATIVE_OCR_ARCHIVES[target]
    assertExactStagedArchive(target, entry)
    assert.equal(replaceScratchCatalog(original, APPROVED_NATIVE_OCR_ARCHIVES), original, 'built public catalog differs from source')
    for (const [platform, sha] of Object.entries(EXPERIMENTAL_OCR_BINARY_SHA256))
      assert.equal(replaceScratchWorkerPin(pinSource, platform, sha), pinSource, 'built public worker pin differs from source')
    info.npm = { ...info.npm, entry }
  } else {
  writeFileSync(canary, replaceScratchWorkerPin(pinSource, target, info.workerSha256))
  const entry = info.npm.entry
  let altered = replaceScratchCatalog(original, { [target]: entry })
  // Only substitute the external HTTPS transport; the real Host route,
  // downloader (including SHA and size checks), installer and UI are unchanged.
  const fixture = `const moduleFetch = async (url, options) => {
    const fs = await import('node:fs/promises')
    const { homedir } = await import('node:os')
    if (await fs.realpath(homedir()) !== await fs.realpath(${JSON.stringify(home)}))
      throw Error('native OCR Desktop fixture refused non-isolated home')
    const registry = ${JSON.stringify(entry.url)}
    const mirror = registry.replace('https://registry.npmjs.org/', 'https://cdn.npmmirror.com/packages/').replace('/-/', '/0.0.0-staging/')
    const source = String(url) === registry ? 'registry' : String(url) === mirror ? 'mirror' : ''
    if (!source || options.credentials !== 'omit' || options.redirect !== 'manual')
      throw Error('native OCR Desktop fixture rejected external request')
    const mode = await fs.readFile(${JSON.stringify(mode)}, 'utf8')
    if (!['corrupt', 'good'].includes(mode) || mode === 'corrupt' && source !== 'registry') throw Error('invalid OCR fixture mode')
    const key = mode + '-' + source
    await fs.appendFile(${JSON.stringify(requests)}, key + '\\n')
    const bytes = await fs.readFile(${JSON.stringify(npmPath)})
    if (mode === 'corrupt') bytes[Math.floor(bytes.length / 2)] ^= 255
    // Emit a real first chunk; pause the body until the Renderer observes the
    // exact meter. Good-registry then fails midstream to exercise mirror reset.
    const first = source === 'mirror' ? 524288 : 1048576
    if (bytes.length <= first) throw Error('OCR fixture archive is too small for staged progress')
    return new Response(new ReadableStream({ async start(controller) {
      controller.enqueue(bytes.subarray(0, first))
      const deadline = Date.now() + 45000
      try {
        while (await fs.readFile(${JSON.stringify(release)}, 'utf8') !== key) {
          if (Date.now() >= deadline) throw Error('Desktop OCR progress observation timed out')
          options.signal?.throwIfAborted()
          await new Promise(resolve => setTimeout(resolve, 50))
        }
        if (mode === 'good' && source === 'registry') throw Error('injected network interruption after partial download')
        controller.enqueue(bytes.subarray(first)); controller.close()
      } catch (error) { controller.error(error) }
    }}), { headers: { 'content-length': String(bytes.length) } })
  }`
  altered = replaceOnce(altered,
    "const moduleFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined", fixture)
  writeFileSync(catalog, altered)
  }
  const isolatedEnv = { HOME: home, USERPROFILE: home }
  if (process.platform === 'win32') {
    isolatedEnv.HOMEDRIVE = parse(home).root.replace(/[\\\\/]$/, '')
    isolatedEnv.HOMEPATH = home.slice(isolatedEnv.HOMEDRIVE.length)
  }
  const installation = join(home, '.dsh-vision-router', 'ocr', 'ppocrv6-small')
  const worker = join(installation, process.platform === 'win32' ? 'worker.exe' : 'worker')
  return { copied, isolatedEnv, info, mode, requests, release, installation, worker, bmp, expected, publicRegistry }
}

async function waitEnabled(button) {
  await button.waitFor({ state: 'visible', timeout: 30000 })
  // Playwright trial click checks enabled/actionable without dispatching a click.
  await button.click({ trial: true, timeout: 30000 })
}

// The production settings layout assembles the actual folding plugin cards;
// do not act on the old nav/main template that gets replaced during injection.
async function openNativeOcrCard(page) {
  const card = page.locator('.vr-ia-plugin-card').filter({
    has: page.locator('.vr-ia-plugin-card-name').filter({ hasText: /^(?:本地与设备|Local & device|OCR 与设备|OCR & device)$/ }),
  })
  const header = card.locator('.vr-ia-plugin-card-header')
  await header.waitFor({ state: 'visible', timeout: 30000 })
  if (await header.getAttribute('aria-expanded') !== 'true') await header.click()
  const body = card.locator('.vr-ia-plugin-card-body')
  await body.waitFor({ state: 'visible', timeout: 30000 })
  assert.equal(await header.getAttribute('aria-expanded'), 'true')
  return body
}

export async function exerciseExactDesktopOcr(page, context) {
  const { info, mode, requests, release, installation, worker, bmp, expected, publicRegistry } = context
  const panel = await openNativeOcrCard(page)
  const download = panel.getByRole('button', { name: /下载并安装 PP-OCRv6|Download and install PP-OCRv6/ })
  const refresh = panel.getByRole('button', { name: /刷新安装状态|Refresh installation status/ })
  const remove = panel.getByRole('button', { name: /卸载 PP-OCRv6|Remove PP-OCRv6/ })
  const meter = panel.getByRole('progressbar', {name: /PP-OCRv6 下载进度|PP-OCRv6 download progress/})
  const downloadStatus = panel.getByRole('status').filter({hasText:/正在下载 PP-OCRv6|Downloading PP-OCRv6/i})
  async function expectBytes(received, mirror=false){
    await meter.waitFor({state:'visible',timeout:20000})
    await page.waitForFunction(({received,total})=>Array.from(document.querySelectorAll('progress')).some(p=>p.value===received&&p.max===total),{received,total:info.npm.entry.npmBytes},{timeout:20000})
    assert.equal(Number(await meter.getAttribute('value')),received)
    assert.equal(Number(await meter.getAttribute('max')),info.npm.entry.npmBytes)
    if(mirror)assert.match(await downloadStatus.innerText(),/镜像重试|mirror retry/i)
    else assert.doesNotMatch(await downloadStatus.innerText(),/镜像重试|mirror retry/i)
    assert.equal(await download.isDisabled(),true)
  }
  const errorAlert = panel.getByRole('alert')
  const ready = panel.getByText(/已经安装且完整性校验通过|Installed and integrity-verified|已安装 · 完整性已校验|Installed · Integrity verified/)
  await waitEnabled(download)
  assert.equal(existsSync(installation), false)
  if (publicRegistry) {
    await download.click()
  } else {
    await download.click()
    await expectBytes(1048576)
    writeFileSync(release, 'corrupt-registry')
    await errorAlert.waitFor({ state: 'visible', timeout: 60000 })
    assert.match(await errorAlert.innerText(), /native OCR npm tarball integrity mismatch/i,
      'unexpected Host rejection; report the actual error rather than timing out')
    assert.equal(existsSync(installation), false)
    assert.equal(readFileSync(requests, 'utf8'), 'corrupt-registry\n')
    writeFileSync(mode, 'good')
    await refresh.click()
    await waitEnabled(download)
    await download.click()
    await expectBytes(1048576)
    writeFileSync(release, 'good-registry')
    await expectBytes(524288,true)
    writeFileSync(release, 'good-mirror')
  }
  await Promise.race([
    ready.waitFor({ state: 'visible', timeout: 210000 }),
    errorAlert.waitFor({ state: 'visible', timeout: 210000 })
      .then(async () => { throw new Error('native OCR installation failed: ' + await errorAlert.innerText()) }),
  ])
  const secondary = panel.locator('[data-vr-ocr-offline]')
  if (await secondary.count()) {
    assert.equal(await download.count(), 0, 'installed engine must not show an unavailable download action')
    if (!await secondary.evaluate(el => el.open)) await secondary.locator('summary').click()
    await waitEnabled(remove)
  } else {
    await waitEnabled(remove)
    assert.equal(await download.isDisabled(), true)
  }
  if (!publicRegistry) assert.equal(readFileSync(requests, 'utf8'), 'corrupt-registry\ngood-registry\ngood-mirror\n')
  assert.equal(hash(readFileSync(worker)), info.workerSha256)
  for (const [name, fact] of Object.entries(info.manifest.files)) {
    assert.match(name, /^(?:models\/)?[A-Za-z0-9._-]+$/)
    assert.ok(!name.split('/').some(x => x === '.' || x === '..'))
    const bytes = readFileSync(join(installation, name))
    assert.equal(bytes.length, fact.bytes)
    assert.equal(hash(bytes), fact.sha256)
  }
  assert.deepEqual(json(join(installation, 'MANIFEST.json')), info.manifest)
  const { encodeNativeOcrRgbFrame, runIsolatedLocalOcr } = await import(pathToFileURL(join(context.copied, 'lib/native-ocr-supervisor.js')).href)
  const { rgb, width, height } = decodeBmp(readFileSync(bmp))
  const recognized = await runIsolatedLocalOcr(encodeNativeOcrRgbFrame(rgb, width, height), {
    executable: worker, args: [join(installation, 'models')], timeoutMs: 22000,
  })
  assert.equal(recognized.engine, 'ncnn')
  assert.equal(recognized.text.replace(/\s+/g, ''), expected.replace(/\s+/g, ''))
  return recognized
}

export { OCR_TOOL_CALL_ID, OCR_PROMPT_MARKER, OCR_RENDERED_MARKER, readNativeOcrToolResult } from './native-ocr-desktop-tool-evidence.mjs'

export async function finishExactDesktopOcr(page, context, recognized, agentEvidence) {
  assert.equal(agentEvidence.engine, 'ncnn')
  const { info, installation, expected, publicRegistry } = context
  assert.equal(agentEvidence.text.replace(/\s+/g, ''), expected.replace(/\s+/g, ''))
  assert.equal(agentEvidence.visionRequestsDuringOcr, 0)
  assert.equal(agentEvidence.toolCalls, 1)
  const panel = await openNativeOcrCard(page)
  const download = panel.getByRole('button', { name: /下载并安装 PP-OCRv6|Download and install PP-OCRv6/ })
  const remove = panel.getByRole('button', { name: /卸载 PP-OCRv6|Remove PP-OCRv6/ })
  // Reopening Settings remounts its package-owned component. Its initial
  // render has no OCR status yet, so an immediate count() can miss the
  // disclosure and leave the subsequently mounted Remove button hidden.
  // Wait for the same verified installed state used by the install phase.
  await panel.getByText(/已经安装且完整性校验通过|Installed and integrity-verified|已安装 · 完整性已校验|Installed · Integrity verified/).waitFor({ state: 'visible', timeout: 30000 })
  const secondary = panel.locator('[data-vr-ocr-offline]')
  if (await secondary.count() && !await secondary.evaluate(el => el.open)) await secondary.locator('summary').click()
  await waitEnabled(remove)
  // The actual Electron dialog must appear. Reject once and verify the
  // installation still exists before allowing an explicit affirmative click.
  await Promise.all([
    page.waitForEvent('dialog', { timeout: 10000 }).then(dialog => dialog.dismiss()),
    remove.click(),
  ])
  assert.equal(existsSync(installation), true, 'cancelled OCR removal must preserve installed files')
  await waitEnabled(remove)
  await Promise.all([
    page.waitForEvent('dialog', { timeout: 10000 }).then(dialog => dialog.accept()),
    remove.click(),
  ])
  await waitEnabled(download)
  assert.equal(existsSync(installation), false)
  const evidence = {
    schemaVersion: 1, target, archiveSha256: info.archive.sha256, workerSha256: info.workerSha256,
    npmSha256: info.npm.entry.npmSha256, npmBytes: info.npm.entry.npmBytes,
    realDesktopHost: true, realElectronRenderer: true, actualGuiClicks: true,
    injectedHttps: !publicRegistry, actualPublicHttps: publicRegistry, realInstaller: true, realWorker: true,
    installedWorkerSupervisorOcr: true, hostAgentOcrToolVerified: true,
    agentEvidence,
    actualRecognition: recognized.text, confidence: recognized.confidence,
    phases: ['fresh-home', ...(publicRegistry ? ['public-registry-gui-download'] : ['download-busy', 'corrupt-download-error', 'refresh-retry', 'exact-stream-byte-progress', 'mirror-retry-progress']),
      'verified-install-status', 'installed-payload-readback', 'installed-worker-ocr', 'agent-vision-ocr-returned-ncnn', 'gui-uninstall'],
    distributionReady: false, ownerPublicationAuthorized: false
  }
  writeFileSync(process.env.DVR_NATIVE_OCR_DESKTOP_REPORT, JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' })
  console.log('DVR_EXACT_DESKTOP_OCR=' + JSON.stringify(evidence))
}
