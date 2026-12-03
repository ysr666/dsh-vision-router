import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { download, resolveAsset } from '../scripts/ci-pnpm-native-bootstrap.mjs'

const bytes = Buffer.from('fixture only')
const expected = { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
const url = 'https://example.invalid/fixture'
const pause = async () => {}
const ok = () => new Response(bytes)

test('native pnpm selects reviewed platform pins and rejects Intel Mac', () => {
  for (const [platform, arch] of [['linux', 'x64'], ['darwin', 'arm64'], ['win32', 'x64']]) {
    const asset = resolveAsset(platform, arch)
    assert.match(asset.sha256, /^[a-f0-9]{64}$/)
    assert.ok(asset.size > 0)
  }
  assert.equal(resolveAsset('darwin', 'x64'), null)
  assert.equal(resolveAsset('unknown', 'x64'), null)
})

test('native pnpm download verifies bytes', async () => {
  assert.deepEqual(await download(url, expected, { request: async () => ok(), pause }), bytes)
})

test('native pnpm retries only a bounded number of transient failures', async () => {
  let calls = 0
  assert.deepEqual(await download(url, expected, { request: async () => ++calls < 3 ? new Response('', { status: 503 }) : ok(), pause }), bytes)
  assert.equal(calls, 3)
  calls = 0
  await assert.rejects(download(url, expected, { request: async () => { calls++; throw new Error('network') }, pause }), /network/)
  assert.equal(calls, 3)
})

test('native pnpm rejects HTTP 404 and integrity mismatches without retry', async () => {
  for (const [request, pattern] of [
    [async () => new Response('', { status: 404 }), /HTTP 404/],
    [async () => new Response(Buffer.alloc(bytes.length)), /SHA-256 mismatch/],
    [async () => new Response(Buffer.alloc(bytes.length + 1)), /exceeds pinned size/],
    [async () => new Response(Buffer.alloc(bytes.length - 1)), /size mismatch/],
  ]) {
    let calls = 0
    await assert.rejects(download(url, expected, { request: async () => { calls++; return request() }, pause }), pattern)
    assert.equal(calls, 1)
  }
})
