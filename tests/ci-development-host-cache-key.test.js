import test from 'node:test'
import assert from 'node:assert/strict'
import { developmentHostCacheKey } from '../scripts/ci-development-host-cache-key.mjs'
const fixture = {
  event: 'push', ref: 'refs/heads/review/web-cache/test', hostSha: 'a'.repeat(40),
  lockSha: 'b'.repeat(64), recipeSha: 'c'.repeat(64), runnerOS: 'Linux', runnerArch: 'X64',
  imageOS: 'ubuntu26', imageVersion: '20261130.1', nodeVersion: 'v24.9.0', pnpmVersion: '11.28.5',
  workspace: '/home/runner/work/dvr/dvr/dsh-current-host', clean: true, publicEnvironment: { CI: 'true', DSH_CLIENT_SAMPLE: 'value' },
}
test('development cache identity is deterministic and binds every build input', () => {
  const key = developmentHostCacheKey(fixture)
  assert.match(key, /^dvr-development-web-v1-[a-f0-9]{64}$/)
  assert.equal(key, developmentHostCacheKey({ ...fixture, publicEnvironment: { DSH_CLIENT_SAMPLE: 'value', CI: 'true' } }))
  for (const [name, value] of Object.entries({ ref:'refs/heads/review/web-cache/other',hostSha:'d'.repeat(40),lockSha:'d'.repeat(64),recipeSha:'d'.repeat(64),runnerArch:'ARM64',imageOS:'ubuntu24',imageVersion:'20261201.1',nodeVersion:'v24.21.0',pnpmVersion:'11.30.0',workspace:'/other',publicEnvironment:{CI:'false'} })) {
    assert.notEqual(key, developmentHostCacheKey({ ...fixture, [name]: value }), name)
  }
})
test('development cache refuses main, PRs, dirty or incomplete build identities', () => {
  for (const changed of [{event:'pull_request'},{event:'workflow_dispatch'},{ref:'refs/heads/main'},{ref:'refs/heads/review/web/test'},{ref:'refs/heads/dev/test'},{clean:false},{hostSha:'main'},{lockSha:'missing'},{recipeSha:'missing'},{imageVersion:''},{runnerOS:'Windows'},{workspace:''}]) {
    assert.equal(developmentHostCacheKey({...fixture,...changed}),null,JSON.stringify(changed))
  }
})
