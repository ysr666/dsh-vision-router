import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import semver from 'semver'

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const range = pkg.engines.dsh
const satisfies = version => semver.satisfies(version, range, { includePrerelease: true })

test('manifest admits the bounded DSH 0.3.0 release train plus the bounded 0.4.0 release train', () => {
  assert.equal(range, '>=0.2.1-rc.5 <0.3.1-0 || >=0.4.0-alpha.1 <0.4.1-0')
  assert.equal(pkg.engines.node, '>=24.9.0')
  assert.equal(pkg.peerDependencies['@deepseek-ai/dsh-llm-deepseek'], range)
  for (const version of ['0.2.1-rc.5', '0.2.2-rc.1', '0.2.99', '0.3.0-0', '0.3.0-alpha.1',
    '0.3.0-alpha.2', '0.3.0-alpha.999', '0.3.0-beta.1', '0.3.0-rc.1', '0.3.0-rc.4', '0.3.0-rc.5', '0.3.0-rc.999', '0.3.0', '0.3.0+build.1', '0.4.0-alpha.1', '0.4.0-alpha.1.1', '0.4.0-alpha.2', '0.4.0-alpha.3', '0.4.0-beta.1', '0.4.0-rc.1', '0.4.0']) {
    assert.equal(satisfies(version), true, version)
  }
  for (const version of ['0.1.7', '0.2.0', '0.2.1-rc.4', '0.3.1-0', '0.3.1-alpha.1',
    '0.3.1-rc.1', '0.3.1', '0.4.0-0', '0.4.0-alpha.0', '0.4.1-0', '0.4.1-alpha.1', '0.4.1-rc.1', '0.4.1', '0.5.0-alpha.1', '1.0.0', 'invalid']) {
    assert.equal(satisfies(version), false, version)
  }
})

test('public documentation separates Host admission from actual qualification and recommendation', async () => {
  for (const file of ['../README.md', '../README.zh.md', '../docs/architecture/dsh-support-window.md']) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8')
    assert.match(source, /0\.2\.1-rc\.5/, file)
    assert.match(source, /0\.2\.2-rc\.1/, file)
    assert.match(source, /24\.9\.0/, file)
    assert.ok(source.includes('0.3.0') && source.includes('0.3.1') && source.includes('0.4.0-alpha.1') && source.includes('0.4.0-alpha.2') && source.includes('0.4.1'), file)
  }
})
