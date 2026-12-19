import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyPhaseEReceipt } from '../scripts/dsh-desktop-phase-e-receipt.mjs'

const scope = { version: '0.2.2-rc.5', platform: 'win32' }
const valid = () => ({
  ok: true, dsh: scope.version, platform: scope.platform, unrelated: 'not for upload',
  phaseEPicker: {
    exactPickerPath:true, hiddenTwinViaVisionToggle:true, sameSession:true, unknownNotPromoted:true,
    unknownGrantRejected:true, unknownPolicyWrites:0, unknownStreamAttempts:0,
  },
  phaseEReplay: {
    wire:{originalPixelsPreserved:true,textTwinHandleOnly:true,ordinaryCorrelationPreserved:true},
    hostAndRenderer:{distinctElectronAndHost:true,sameSavedSession:true,secondUpload:false},
  },
})

test('strict explicit Phase E emits only allowlisted source-build proof', () => {
  const result = verifyPhaseEReceipt(valid(), scope)
  assert.equal(result.qualification, 'source-built-desktop')
  assert.deepEqual(result.phaseEReplay, valid().phaseEReplay)
  assert.equal('unrelated' in result, false)
})
test('reject failed result, generic green and old picker-only receipts', () => {
  assert.throws(() => verifyPhaseEReceipt({...valid(),ok:false},scope),/renderer/)
  assert.throws(() => verifyPhaseEReceipt({ok:true,dsh:scope.version,platform:scope.platform},scope),/phaseEPicker/)
  assert.throws(() => verifyPhaseEReceipt({...valid(),phaseEReplay:undefined},scope),/phaseEReplay.wire/)
})
test('reject missing independent witness, wrong version/platform and altered negatives', () => {
  const half = valid()
  delete half.phaseEReplay.hostAndRenderer
  assert.throws(() => verifyPhaseEReceipt(half,scope),/hostAndRenderer/)
  assert.throws(() => verifyPhaseEReceipt(valid(),{...scope,version:'signed-rc2'}),/Host version/)
  assert.throws(() => verifyPhaseEReceipt(valid(),{...scope,platform:'darwin'}),/platform/)
  for (const [path,key,value] of [
    [['phaseEPicker'],'hiddenTwinViaVisionToggle',false],
    [['phaseEPicker'],'unknownStreamAttempts',1],
    [['phaseEPicker'],'unknownPolicyWrites','0'],
    [['phaseEReplay','hostAndRenderer'],'secondUpload',true],
    [['phaseEReplay','wire'],'textTwinHandleOnly',false],
  ]) {
    const receipt = valid()
    path.reduce((object,p) => object[p],receipt)[key] = value
    assert.throws(() => verifyPhaseEReceipt(receipt,scope),/missing or failed/)
  }
})
