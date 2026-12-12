import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { readBoundedRegularFile } from './read-bounded-regular-file.mjs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const MAX_FILES = 4096
const MAX_BYTES = 64 * 1024 * 1024
const ROOT_FILES = ['entry.js', 'index.js']
// The canonical builder also emits a native browser chunk without a tracked
// src counterpart. Keep this explicit, not a wildcard over generated files.
const GENERATED_FILES = ['lib/client.activation.js']
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const isSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)
const isRun = value => typeof value === 'string' && /^[1-9][0-9]*$/.test(value)

function identity({ sourceSha, runId, attempt }) {
  if (!isSha(sourceSha) || !isRun(runId) || !isRun(attempt)) throw Error('Invalid CI runtime artifact identity')
  return { sourceSha, runId, attempt }
}

function safePath(path) {
  return typeof path === 'string' && /^[A-Za-z0-9_.\/-]+$/.test(path) &&
    !path.split('/').some(part => !part || part === '.' || part === '..') &&
    (ROOT_FILES.includes(path) || path.startsWith('lib/'))
}

async function files(root, prefix = '') {
  const rows = []
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const relative = prefix + entry.name
    if (entry.isDirectory()) rows.push(...await files(join(root, entry.name), relative + '/'))
    else if (entry.isFile()) rows.push(relative)
    else throw Error('Unexpected non-regular CI artifact input: ' + relative)
    if (rows.length > MAX_FILES) throw Error('CI runtime artifact file count exceeds bound')
  }
  return rows.sort()
}

async function expectedPaths(repoRoot) {
  const source = await files(join(repoRoot, 'src'))
  const paths = [...source.map(path => path.endsWith('.d.ts') ? path : path.endsWith('.ts') ? path.slice(0, -3) + '.js' : path), ...GENERATED_FILES].sort()
  if (paths.length !== new Set(paths).size || !ROOT_FILES.every(path => paths.includes(path)) ||
      paths.some(path => !safePath(path))) throw Error('Unsupported CI runtime artifact source surface')
  return paths
}

async function regularBytes(path, maxBytes = MAX_BYTES) {
  return readBoundedRegularFile(path, maxBytes, { rejectSymlink: true })
}

async function snapshotFor(tree, paths) {
  let size = 0
  const rows = [], contents = new Map()
  for (const path of paths) {
    const bytes = await regularBytes(join(tree, path), MAX_BYTES - size)
    size += bytes.length
    rows.push({ path, bytes: bytes.length, sha256: sha256(bytes) })
    contents.set(path, bytes)
  }
  return { rows, contents }
}

function same(a, b) { return JSON.stringify(a) === JSON.stringify(b) }

export async function stageRuntimeArtifact({ repoRoot, artifactRoot, ...ids }) {
  const id = identity(ids)
  const paths = await expectedPaths(repoRoot)
  const { rows, contents } = await snapshotFor(repoRoot, paths)
  await mkdir(artifactRoot, { recursive: false })
  const tree = join(artifactRoot, 'tree')
  for (const { path } of rows) {
    const dest = join(tree, path)
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, contents.get(path), { flag: 'wx' })
  }
  await writeFile(join(artifactRoot, 'manifest.json'), JSON.stringify({ schema: 1, ...id, files: rows }) + '\n', { flag: 'wx' })
  return rows.length
}

export async function restoreRuntimeArtifact({ repoRoot, artifactRoot, ...ids }) {
  const id = identity(ids)
  const manifest = JSON.parse(await regularBytes(join(artifactRoot, 'manifest.json')))
  const paths = await expectedPaths(repoRoot)
  const tree = join(artifactRoot, 'tree')
  if (manifest.schema !== 1 || manifest.sourceSha !== id.sourceSha || manifest.runId !== id.runId ||
      manifest.attempt !== id.attempt || !Array.isArray(manifest.files) ||
      !same(await files(tree), paths) || !same(manifest.files.map(row => row.path), paths))
    throw Error('CI runtime artifact identity or file surface mismatch')
  // Verify the entire artifact before touching the local generated tree.
  const { rows, contents } = await snapshotFor(tree, paths)
  if (!same(rows, manifest.files)) throw Error('CI runtime artifact integrity mismatch')
  await Promise.all([...ROOT_FILES, 'lib'].map(path => rm(join(repoRoot, path), { recursive: path === 'lib', force: true })))
  for (const path of paths) {
    const dest = join(repoRoot, path)
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, contents.get(path), { flag: 'wx' })
  }
  return paths.length
}

async function main() {
  const [mode, target] = process.argv.slice(2)
  if (!['stage', 'restore'].includes(mode) || !target) throw Error('usage: ci-dvr-runtime-artifact.mjs stage|restore artifact-directory')
  const repoRoot = process.cwd()
  const rev = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' })
  if (rev.status !== 0 || rev.stdout.trim() !== process.env.GITHUB_SHA) throw Error('CI checkout does not match run source')
  const args = { repoRoot, artifactRoot: resolve(target), sourceSha: rev.stdout.trim(),
    runId: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT }
  const count = await (mode === 'stage' ? stageRuntimeArtifact(args) : restoreRuntimeArtifact(args))
  console.log(mode + ' exact same-run DVR artifact: ' + count + ' files')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main()
