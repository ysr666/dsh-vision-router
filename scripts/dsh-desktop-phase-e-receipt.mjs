import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const required = {
  phaseEPicker: {
    exactPickerPath: true, hiddenTwinViaVisionToggle: true, sameSession: true, unknownNotPromoted: true,
    unknownGrantRejected: true, unknownPolicyWrites: 0, unknownStreamAttempts: 0,
  },
  'phaseEReplay.wire': {
    originalPixelsPreserved: true, textTwinHandleOnly: true, ordinaryCorrelationPreserved: true,
  },
  'phaseEReplay.hostAndRenderer': {
    distinctElectronAndHost: true, sameSavedSession: true, secondUpload: false,
  },
}

export function verifyPhaseEReceipt(receipt, { version, platform }) {
  assert.ok(version && platform, 'expected Host version and runner platform are required')
  assert.equal(receipt?.ok, true, 'renderer did not finish its assertions')
  assert.equal(receipt.dsh, version, 'wrong source Host version')
  assert.equal(receipt.platform, platform, 'wrong desktop platform')
  const result = { schema: 1, qualification: 'source-built-desktop', platform, dsh: version, phaseEReplay: {} }
  for (const [path, fields] of Object.entries(required)) {
    const [root, child] = path.split('.')
    const actual = child ? receipt[root]?.[child] : receipt[root]
    for (const [name, value] of Object.entries(fields)) {
      assert.equal(actual?.[name], value, `missing or failed Phase E witness: ${path}.${name}`)
    }
    if (child) result[root][child] = fields
    else result[root] = fields
  }
  return result
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, version, platform, output] = process.argv.slice(2)
  assert.ok(input && output && input !== output, 'expected distinct input and output receipt paths')
  const verified = verifyPhaseEReceipt(JSON.parse(readFileSync(input, 'utf8')), { version, platform })
  writeFileSync(output, JSON.stringify(verified, null, 2) + '\n', { flag: 'wx' })
  console.log('Verified explicit Phase E picker + wire replay + Host/renderer replay (source build only)')
}
