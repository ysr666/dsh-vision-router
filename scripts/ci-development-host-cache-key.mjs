import { createHash } from 'node:crypto'
import { readFileSync, appendFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const sha256 = value => createHash('sha256').update(value).digest('hex')
const reviewedRef = /^refs\/heads\/review\/web-cache\/[A-Za-z0-9._/-]+$/

// Cache is explicitly development-only; formal PR/main/release lanes never consume it.
export function developmentHostCacheKey(input) {
  if (input.event !== 'push' || !reviewedRef.test(input.ref)) return null
  const { hostSha, lockSha, recipeSha, runnerOS, runnerArch, imageOS, imageVersion, nodeVersion, pnpmVersion, workspace, publicEnvironment } = input
  if (!/^[a-f0-9]{40}$/.test(hostSha) || ![lockSha, recipeSha].every(x => /^[a-f0-9]{64}$/.test(x))) return null
  if (runnerOS !== 'Linux' || ![runnerArch, imageOS, imageVersion, nodeVersion, pnpmVersion, workspace].every(x => typeof x === 'string' && x.trim())) return null
  if (input.clean !== true) return null
  const identity = [input.ref, hostSha, lockSha, recipeSha, runnerOS, runnerArch, imageOS, imageVersion, nodeVersion, pnpmVersion, workspace, Object.entries(publicEnvironment ?? {}).sort(([a],[b]) => a.localeCompare(b))]
  return 'dvr-development-web-v1-' + sha256(JSON.stringify(identity))
}

function run() {
  const env = process.env
  const command = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()
  const key = developmentHostCacheKey({
    event: env.GITHUB_EVENT_NAME, ref: env.GITHUB_REF ?? '',
    hostSha: command('git', ['rev-parse', 'HEAD']),
    lockSha: sha256(readFileSync('pnpm-lock.yaml')),
    recipeSha: sha256(Buffer.concat([readFileSync(fileURLToPath(import.meta.url)), readFileSync(new URL('../.github/workflows/development-validation.yml', import.meta.url))])),
    runnerOS: env.RUNNER_OS, runnerArch: env.RUNNER_ARCH,
    imageOS: env.ImageOS, imageVersion: env.ImageVersion,
    nodeVersion: process.version, pnpmVersion: command('pnpm', ['--version']),
    workspace: process.cwd(),
    clean: command('git', ['status', '--porcelain=v1', '--untracked-files=normal']) === '',
    publicEnvironment: Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith('DSH_') || name.startsWith('VITE_') || ['CI','LEFTHOOK','NODE_ENV','RUSTFLAGS','CFLAGS','CXXFLAGS','CC','CXX'].includes(name))),
  })
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, 'key=' + (key ?? '') + '\n')
  console.log(key ? 'Isolated development Host cache key: ' + key : 'Host cache unavailable; use cold build')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run()
