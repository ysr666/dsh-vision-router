// CI-only bootstrap for the pinned pnpm release; no product or publishing changes.
// Pins are the official pnpm/pnpm v11.20.0 GitHub release asset SHA-256
// digests and sizes, independently recorded before downloading on the runner.
// Unlike pnpm/setup, this path trusts the reviewed GitHub release digests;
// it does not claim npm registry signature verification.
import { createHash } from 'node:crypto'
import { access, appendFile, chmod, mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const VERSION = '11.20.0'
const ASSETS = Object.freeze({
  "pnpm-linux-x64.tar.gz": {
    "size": 51001582,
    "sha256": "b4ad6ad2b21db2f8cd50af416c3aa148ba704c31c84893f465a770a01c2c4572"
  },
  "pnpm-linux-arm64.tar.gz": {
    "size": 51275543,
    "sha256": "f00fc2041bb41742b7943bf2bb24183ad20320e8384824a8031eb94edf2f57a5"
  },
  "pnpm-darwin-arm64.tar.gz": {
    "size": 47994348,
    "sha256": "4bc97fea72e5c92eec1fefc8d410c35d01e0d0d52f3160c59f38c32db58b5cd2"
  },
  "pnpm-win32-x64.zip": {
    "size": 40833076,
    "sha256": "ea2528bdc3d96a1ff3c35587dc48ca692b39d77f08f26df4adeaaa9eb427024e"
  },
  "pnpm-win32-arm64.zip": {
    "size": 36798926,
    "sha256": "5b39112b344ac95cc44531464ae9c19520ed062f3956a528f7ca19baf2802af6"
  }
})

export async function download(url, expected, { request = fetch, pause = delay } = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    console.log('Download attempt', attempt, url)
    let bytes
    try {
      const response = await request(url, { signal: AbortSignal.timeout(45_000) })
      if (!response.ok) {
        if (response.status !== 429 && response.status < 500) {
          throw Object.assign(new Error('HTTP ' + response.status), { permanent: true })
        }
        throw new Error('HTTP ' + response.status)
      }
      // Never execute or unpack anything until the complete archive matches
      // the independently pinned size and digest.
      if (!response.body) throw new Error('Missing response body')
      const chunks = []
      let length = 0
      for await (const chunk of response.body) {
        length += chunk.length
        if (length > expected.size) throw Object.assign(new Error('Archive exceeds pinned size'), { permanent: true })
        chunks.push(chunk)
      }
      bytes = Buffer.concat(chunks, length)
    } catch (error) {
      if (error.permanent || attempt === 3) throw error
      console.warn('Download retry:', String(error))
      await pause(attempt * 1000)
      continue
    }
    if (bytes.length !== expected.size) throw new Error('Archive size mismatch')
    if (createHash('sha256').update(bytes).digest('hex') !== expected.sha256) throw new Error('Archive SHA-256 mismatch')
    return bytes
  }
  throw new Error('Download attempts exhausted')
}

export function resolveAsset(platform, arch) {
  const name = 'pnpm-' + platform + '-' + arch + (platform === 'win32' ? '.zip' : '.tar.gz')
  return Object.hasOwn(ASSETS, name) ? { name, ...ASSETS[name] } : null
}

async function install() {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  if (manifest.packageManager !== 'pnpm@' + VERSION) throw new Error('Update reviewed release digests alongside the pnpm pin')
  const expected = resolveAsset(process.platform, process.arch)
  if (!expected) throw new Error('No pinned pnpm 11 native release for ' + process.platform + '/' + process.arch)
  if (process.platform === 'linux' && !process.report.getReport().header.glibcVersionRuntime) throw new Error('glibc runner required for pinned GNU/Linux archive')
  if (!process.env.GITHUB_PATH || !process.env.GITHUB_ENV) throw new Error('GitHub Actions runner required')
  const dir = await mkdtemp(join(process.env.RUNNER_TEMP || tmpdir(), 'dvr-pnpm-native-'))
  const binDir = join(dir, 'bin')
  await mkdir(binDir)
  const archiveName = expected.name
  const archive = join(dir, archiveName)
  const start = performance.now()
  const bytes = await download('https://github.com/pnpm/pnpm/releases/download/v' + VERSION + '/' + archiveName, expected)
  await writeFile(archive, bytes, { flag: 'wx' })
  console.log('Verified release asset SHA-256:', expected.sha256)
  const extracted = spawnSync(process.platform === 'win32' ? 'tar.exe' : 'tar', ['-xf', archive, '-C', binDir], { stdio: 'inherit', timeout: 30_000 })
  if (extracted.error || extracted.status !== 0) throw extracted.error || new Error('Archive extraction failed')
  const executable = join(binDir, process.platform === 'win32' ? 'pnpm.exe' : 'pnpm')
  await access(executable)
  if (process.platform !== 'win32') await chmod(executable, 0o755)
  const version = spawnSync(executable, ['--version'], { encoding: 'utf8', timeout: 15_000 })
  if (version.error || version.status !== 0 || version.stdout.trim() !== VERSION) throw version.error || new Error('Unexpected executable version: ' + version.stdout)
  await appendFile(process.env.GITHUB_PATH, binDir + '\n')
  await appendFile(process.env.GITHUB_ENV, 'PNPM_HOME=' + binDir + '\n')
  console.log(JSON.stringify({ stage: 'native-bootstrap', platform: process.platform, arch: process.arch, pnpm: VERSION, elapsedMs: Math.round(performance.now() - start) }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await install()
