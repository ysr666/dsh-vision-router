import test from 'node:test'
import assert from 'node:assert/strict'
import {computePixelDiff} from '../lib/core-primitives.js'
import {producedUsableToolEvidence} from '../lib/structured-flow-hardening.js'

test('sparse real pixel differences remain valid structured evidence despite four-decimal display rounding', () => {
  const width=2000, height=2000
  const original=Buffer.alloc(width*height*4)
  const rebuilt=Buffer.from(original)
  rebuilt[4]=255
  const diff=computePixelDiff(original, rebuilt, 0, width,height)
  const report={width,height,differingPixels:diff.differing,totalPixels:diff.total,diffRatio:Number(diff.ratio.toFixed(4)),worstRegions:diff.cells.slice(0,5).map(cell=>({...cell,ratio:Number(cell.ratio.toFixed(4))}))}
  assert.deepEqual([report.differingPixels,report.worstRegions[0].differing,report.worstRegions[0].ratio],[1,1,0])
  assert.equal(producedUsableToolEvidence('vision_pixel_diff',JSON.stringify(report)),true)
  assert.equal(producedUsableToolEvidence('vision_pixel_diff',JSON.stringify({...report,worstRegions:[{...report.worstRegions[0],ratio:0.99}]})),false)
})
