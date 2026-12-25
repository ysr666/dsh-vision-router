import test from 'node:test'
import assert from 'node:assert/strict'
import {computePixelDiff} from '../lib/core-primitives.js'
import {compareRgbaStreams} from '../lib/pixel-diff-stream.js'

test('full-frame and streaming pixel diffs rank the same documented 8×8 grid for non-divisible dimensions',async()=>{
  for(const [width,height] of [[9,9],[101,111],[4,2]]) {
    const a=Buffer.alloc(width*height*4),b=Buffer.from(a)
    for(let i=0;i<b.length;i+=4) b[i]=255
    async function* stream(data) { yield data }
    const full=computePixelDiff(a,b,0,width,height)
    const streamed=await compareRgbaStreams(stream(a),stream(b),{width,height,threshold:0})
    assert.equal(full.cells.length, Math.min(width,8)*Math.min(height,8))
    assert.deepEqual(full.cells,streamed.cells)
  }
})
