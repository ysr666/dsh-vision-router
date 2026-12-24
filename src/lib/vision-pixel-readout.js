// VISTA-inspired discrete readout of a currently authorized visual attachment.
// Independent implementation: no historical discovery, path fallback, new storage,
// network/model call or model-visible tool image. Host archive authority is unresolved.
import { ImageResourceGovernor } from './image-resource-governor.js'

const CANONICAL = /^sha256:[0-9a-f]{64}$/
const HANDLE = /^sha256:[0-9a-f]{8,64}$/
const MAX_SOURCE_PIXELS = 40_000_000
const MAX_SOURCE_BYTES = 20 * 1024 * 1024
const MAX_REGION_PIXELS = 4_000_000
const COORDINATE_FRAME = 'decoded-unrotated-stored-raster-pixels'
const COLOR_SPACE = 'sRGB RGBA 8-bit (decoded; not compressed-file samples)'

function int(n, lo, hi) {
  return Number.isSafeInteger(n) && !Object.is(n, -0) && n >= lo && n <= hi
}
function idOf(ref) {
  const value=ref?.attachmentId
  if(typeof value!=='string') return undefined
  const id=value.toLowerCase()
  return CANONICAL.test(id) ? id : undefined
}
function shapeOf(ref) {
  const {width,height,bytes,mediaType}=ref??{}
  if (!int(width,1,MAX_SOURCE_PIXELS)||!int(height,1,MAX_SOURCE_PIXELS)||
      width*height>MAX_SOURCE_PIXELS||!int(bytes,1,MAX_SOURCE_BYTES)||
      !['image/png','image/jpeg','image/webp','image/gif'].includes(mediaType)) return undefined
  return {width,height,bytes,mediaType}
}
// Recompute authorization directly from the current projected user messages;
// never enumerate or consult warm/cold history caches or raw Session logs.
// A missing or failing projection does not authorize old attachments.
export function currentVisualRef(session, id) {
  if(!session||typeof session.id!=='string'||!session.id||!CANONICAL.test(id)) throw Error('vision_read_pixels: current authorized attachment required')
  let messages
  try { messages=session.deriveMessages?.() } catch { throw Error('vision_read_pixels: current Session projection unavailable') }
  if(!Array.isArray(messages)) throw Error('vision_read_pixels: current Session projection unavailable')
  let found, shape
  for(const message of messages) {
    if(message?.role!=='user'||!Array.isArray(message.content)) continue
    for(const block of message.content) {
      if(block?.type!=='image'||idOf(block.attachment)!==id) continue
      const current=shapeOf(block.attachment)
      if(!current) throw Error('vision_read_pixels: invalid current attachment metadata')
      if(shape&&JSON.stringify(shape)!==JSON.stringify(current)) throw Error('vision_read_pixels: conflicting current attachment metadata')
      shape=current;found=block.attachment
    }
  }
  if(!found) throw Error('vision_read_pixels: attachment not present in current Session projection')
  return {ref:found,shape}
}

function validateGrid(region, rows, columns, shape) {
  if (!int(rows, 1, 8) || !int(columns, 1, 8)) throw TypeError('vision_read_pixels: rows/columns must be 1..8')
  if (!Array.isArray(region) || region.length !== 4 || !region.every(v => int(v, 0, 1_000_000))) throw TypeError('vision_read_pixels: invalid region')
  const [x1,y1,x2,y2]=region
  if(x2>shape.width||y2>shape.height||x2-x1<columns||y2-y1<rows) throw RangeError('vision_read_pixels: invalid sample bounds')
  if((x2-x1)*(y2-y1)>MAX_REGION_PIXELS) throw RangeError('vision_read_pixels: select a region no larger than 4 MP')
}

/** Decode only already leased, Host-verified static 8-bit raster bytes. */
export async function readVisualPixels({ bytes, sharp, signal, region, rows, columns, shape }) {
  signal?.throwIfAborted()
  validateGrid(region,rows,columns,shape)
  if(bytes?.length!==shape.bytes) throw Error('vision_read_pixels: stored encoded size mismatch')
  const opts={ failOn:'error',limitInputPixels:MAX_SOURCE_PIXELS }
  const meta=await sharp(bytes,opts).metadata()
  signal?.throwIfAborted()
  const formatType={png:'image/png',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif'}[meta.format]
  if(meta.width!==shape.width||meta.height!==shape.height||formatType!==shape.mediaType||
     (meta.pages??1)>1||meta.depth!=='uchar'||(meta.bitsPerSample??8)>8)
    throw Error('vision_read_pixels: unsupported raster, precision, animation, or stored metadata mismatch')
  const [x1,y1,x2,y2]=region,w=x2-x1,h=y2-y1
  const {data,info}=await sharp(bytes,opts)
      .extract({left:x1,top:y1,width:w,height:h})
      .toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  signal?.throwIfAborted()
  if(info.channels!==4||info.width!==w||info.height!==h||data.length!==w*h*4)
    throw Error('vision_read_pixels: unexpected decode result')
  const samples=[]
  for(let r=0;r<rows;r++) for(let c=0;c<columns;c++){
    const x=Math.floor((c+0.5)*w/columns), y=Math.floor((r+0.5)*h/rows), i=(y*w+x)*4
    samples.push({x:x+x1,y:y+y1,rgba:[...data.subarray(i,i+4)]})
  }
  return {width:shape.width,height:shape.height,region,rows,columns,samples,
    coordinateFrame:COORDINATE_FRAME,colorSpace:COLOR_SPACE}
}

/** Match exact readout semantics and requested grid before counting as evidence. */
export function isVisualPixelEvidence(value,args) {
  const id=value?.attachmentId, query=typeof args?.attachmentId==='string'?args.attachmentId.trim().toLowerCase():''
  if(!value||!args||typeof id!=='string'||!CANONICAL.test(id)||!HANDLE.test(query)||!id.startsWith(query)||
      value.coordinateFrame!==COORDINATE_FRAME||value.colorSpace!==COLOR_SPACE||
      value.rows!==args.rows||value.columns!==args.columns||
      !int(value.width,1,MAX_SOURCE_PIXELS)||!int(value.height,1,MAX_SOURCE_PIXELS)||
      value.width*value.height>MAX_SOURCE_PIXELS||
      !Array.isArray(value.region)||!Array.isArray(args.region)||value.region.length!==4||args.region.length!==4||
      !value.region.every((v,i)=>v===args.region[i])||
      !Array.isArray(value.samples)||value.samples.length!==value.rows*value.columns) return false
  try{validateGrid(value.region,value.rows,value.columns,{width:value.width,height:value.height})}catch{return false}
  const [x1,y1,x2,y2]=value.region
  return Array.from(value.samples).every((p,i)=>p?.x===x1+Math.floor(((i%value.columns)+0.5)*(x2-x1)/value.columns)&&
    p?.y===y1+Math.floor((Math.floor(i/value.columns)+0.5)*(y2-y1)/value.rows)&&
    Array.isArray(p.rgba)&&p.rgba.length===4&&Array.from(p.rgba).every(v=>int(v,0,255)))
}
const output={schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]}

// A Host storage read can ignore cancellation and keep its promise alive.
// Bound that actual work separately from raster decoding. There is no waiting
// queue on this admission lane: synchronously checking and acquiring on the
// same governor means a third outstanding read fails before reaching storage.
// Its encoded-byte allowance is separate from the existing decode estimate;
// it is not a claim about total process RSS.
export function createPixelAttachmentReadAdmission() {
  const governor = new ImageResourceGovernor({maxBytes:2*MAX_SOURCE_BYTES,maxConcurrent:2})
  return {
    acquire(bytes, {signal} = {}) {
      signal?.throwIfAborted()
      if(!int(bytes,1,MAX_SOURCE_BYTES)) throw RangeError('vision_read_pixels: invalid encoded byte reservation')
      const state=governor.stats()
      if(state.queued!==0||state.activeCount>=state.maxConcurrent||state.activeBytes+bytes>state.maxBytes) return undefined
      return governor.acquire(bytes,{signal})
    },
    stats:()=>governor.stats(),
  }
}
const defaultPixelAttachmentReadAdmission=createPixelAttachmentReadAdmission()

/** Reuse DVR's reader with *explicit current reference*, never its history resolver. */
export function createVisionPixelTools({readImageBytes,loadSharp,acquire,estimate,signalFor,readAdmission=defaultPixelAttachmentReadAdmission}) {
  return [{
    name:'vision_read_pixels',
    description:'Read exact sampled decoded RGBA pixels from an image still present in current Session user messages. Use a valid current attachment handle. Region [x1,y1,x2,y2] uses half-open stored-raster coordinates; rows/columns 1..8. No resize/model call. Not a history discovery tool. Use vision_crop/vision_describe for semantic inspection.',
    parameters:{type:'object',properties:{attachmentId:{type:'string',pattern:'^sha256:[0-9a-fA-F]{8,64}$'},region:{type:'array',items:{type:'integer',minimum:0},minItems:4,maxItems:4},rows:{type:'integer',minimum:1,maximum:8},columns:{type:'integer',minimum:1,maximum:8}},required:['attachmentId','region','rows','columns'],additionalProperties:false},
    output,
    async execute(args,exec) {
      const session=exec?.agent?.session, id=typeof args?.attachmentId==='string'?args.attachmentId.toLowerCase():''
      if(!CANONICAL.test(id)) throw TypeError('vision_read_pixels: canonicalized attachment id required')
      const signal=signalFor(exec)
      signal?.throwIfAborted()
      const first=currentVisualRef(session,id)
      validateGrid(args.region,args.rows,args.columns,first.shape)
      let releaseRead=await readAdmission.acquire(first.shape.bytes,{signal})
      if(releaseRead===undefined) {
        signal?.throwIfAborted()
        return JSON.stringify({
          ok:false,code:'VISION_IMAGE_READ_BUSY',retryable:false,
          reason:'vision_read_pixels: pending attachment reads occupy the read budget; wait for them to settle before requesting more pixel reads',
        })
      }
      try{
        signal?.throwIfAborted()
        const selected=currentVisualRef(session,id)
        if(JSON.stringify(selected.shape)!==JSON.stringify(first.shape)) throw Error('vision_read_pixels: current attachment changed')
        let bytes
        try {
          ;({bytes}=await readImageBytes(exec,id,new Map([[id,selected.ref]]),true))
        }catch(error){
          signal?.throwIfAborted()
          // Provider/storage messages may contain paths or credentials.
          throw Error('vision_read_pixels: attachment cannot be read or verified')
        }
        signal?.throwIfAborted()
        if(JSON.stringify(currentVisualRef(session,id).shape)!==JSON.stringify(selected.shape)) throw Error('vision_read_pixels: current attachment changed')
        if(bytes?.length!==selected.shape.bytes) throw Error('vision_read_pixels: raster cannot be safely decoded')
        // Only actual ready-to-decode pixels take a shared raster permit.
        // Keep encoded admission until raster ownership takes over, then keep
        // the latter until native decoding actually settles, including abort.
        const release=await acquire(estimate('raw',selected.shape.width,selected.shape.height)+selected.shape.bytes,{signal})
        try{
          releaseRead();releaseRead=undefined
          signal?.throwIfAborted()
          if(JSON.stringify(currentVisualRef(session,id).shape)!==JSON.stringify(selected.shape)) throw Error('vision_read_pixels: current attachment changed')
          let result
          try { const sharp=await loadSharp(); result=await readVisualPixels({bytes,sharp,signal,region:args.region,rows:args.rows,columns:args.columns,shape:selected.shape}) }
          catch(error) { signal?.throwIfAborted(); throw Error('vision_read_pixels: raster cannot be safely decoded') }
          signal?.throwIfAborted()
          if(JSON.stringify(currentVisualRef(session,id).shape)!==JSON.stringify(selected.shape)) throw Error('vision_read_pixels: current attachment changed')
          return JSON.stringify({attachmentId:id,...result})
        } finally {release()}
      } finally {releaseRead?.()}
    }
  }]
}
