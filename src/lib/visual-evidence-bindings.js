// OpenVLHarness-inspired typed data bindings, independent implementation.
// Host owns messages and image storage; retain only validated observations for one live turn.
import { randomUUID } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
const groundingReceiptContext=new AsyncLocalStorage()
export function withVisualEvidenceReceipt(receipt,execute){
  return groundingReceiptContext.run(receipt,execute)
}
export function reportGroundingReceipt(id,reported,mapped){
  const receipt=groundingReceiptContext.getStore()
  if(receipt&&typeof id==='string'&&ID.test(id)&&uint(reported)&&uint(mapped)&&mapped<=reported){
    const next={id:id.toLowerCase(),reported,mapped}
    if(receipt.grounding===undefined)receipt.grounding=next
    else if(JSON.stringify(receipt.grounding)!==JSON.stringify(next))receipt.grounding=null
  }
}
const ID=/^sha256:[a-f0-9]{64}$/i
const HANDLE=/^sha256:[a-f0-9]{8,64}$/i
const REF=/^ve:[a-f0-9-]{36}$/
const MAX_RECORDS=24, MAX_ELEMENTS=128, MAX_LABEL=256
const error=(code)=>JSON.stringify({ok:false,code,retryable:false})
const uint=n=>Number.isSafeInteger(n)&&n>=0
function projection(session){
  let messages
  try{messages=session?.deriveMessages?.()}catch{return undefined}
  if(!Array.isArray(messages))return undefined
  const refs=new Map()
  for(const m of messages){
    if(m?.role!=='user'||!Array.isArray(m.content))continue
    for(const b of m.content){
      if(b?.type!=='image')continue
      const a=b.attachment, id=a?.attachmentId
      if(typeof id!=='string'||!ID.test(id))continue
      const k=id.toLowerCase()
      const shape=[a.width,a.height,a.bytes,a.mediaType]
      if(!uint(a.width)||!uint(a.height)||!a.width||!a.height||
          !uint(a.bytes)||!a.bytes||typeof a.mediaType!=='string'){
        refs.set(k,null);continue
      }
      const prev=refs.get(k)
      refs.set(k,refs.has(k)&&(!prev||JSON.stringify(prev)!==JSON.stringify(shape))?null:shape)
    }
  }
  return refs
}
export function selectEvidenceSource(session,source){
  if(typeof source!=='string'||!HANDLE.test(source))return undefined
  const query=source.toLowerCase(), refs=projection(session)
  if(!refs)return undefined
  const matches=[...refs.keys()].filter(id=>id.startsWith(query))
  if(matches.length!==1||!refs.get(matches[0]))return undefined
  return {id:matches[0],shape:refs.get(matches[0])}
}
function stillCurrent(refs,source){
  const shape=refs?.get(source.id)
  return !!shape&&JSON.stringify(shape)===JSON.stringify(source.shape)
}
const box=(p,w,h)=>p&&[p.x1,p.y1,p.x2,p.y2].every(uint)&&p.x1<p.x2&&p.y1<p.y2&&p.x2<=w&&p.y2<=h?[p.x1,p.y1,p.x2,p.y2]:undefined
function observation(tool,v,source,args,receipt){
  if(!v||typeof v!=='object'||v.ok===false||v.width!==source.shape[0]||v.height!==source.shape[1])return undefined
  const [w,h]=source.shape
  // Optional composition: v2 VISTA readout is admitted only by the existing
  // structured-flow validator before capture; no tool or decoder duplicated here.
  if(tool==='vision_read_pixels'){
    if(v.attachmentId!==source.id||v.coordinateFrame!=='decoded-unrotated-stored-raster-pixels'||
        v.colorSpace!=='sRGB RGBA 8-bit (decoded; not compressed-file samples)'||
        !Array.isArray(v.samples)||v.samples.length<1||v.samples.length>64)return undefined
    const items=[]
    for(const [i,p] of v.samples.entries()){
      if(!uint(p?.x)||!uint(p?.y)||p.x>=w||p.y>=h||!Array.isArray(p.rgba)||p.rgba.length!==4||
         !Array.from(p.rgba).every(c=>uint(c)&&c<=255))return undefined
      items.push({number:i+1,x:p.x,y:p.y,rgba:[...p.rgba]})
    }
    return {kind:'pixels',observation:{type:'decoded-raster-samples',provider:null},source:{attachmentId:source.id,width:w,height:h,coordinateFrame:v.coordinateFrame},colorSpace:v.colorSpace,items}
  }
  if(receipt?.id!==source.id)return undefined
  if(tool==='vision_ground'){
    const region=box(v,w,h),target=typeof args?.target==='string'?args.target.slice(0,500):undefined
    if(!region||!target?.trim()||receipt.reported!==1||receipt.mapped!==1)return undefined
    return {kind:'boxes',observation:{type:'model-estimate',provider:null,target},source:{attachmentId:source.id,width:w,height:h,coordinateFrame:'stored-raster-pixels'},items:[{number:1,box:region}]}
  }
  if(tool==='vision_detect'){
    const target=typeof args?.target==='string'&&args.target.trim()!==''?args.target:'interactive elements'
    if(target.length>500||!Array.isArray(v.elements)||v.elements.length>MAX_ELEMENTS||receipt.mapped!==v.elements.length||receipt.reported<receipt.mapped)return undefined
    const items=[]
    for(const [i,e] of v.elements.entries()){
      let region=box(e?.box,w,h)
      if(!region||e.number!==i+1||typeof e.label!=='string'||!e.label.trim()||e.label.length>MAX_LABEL)return undefined
      items.push({number:i+1,box:region,label:e.label})
    }
    return {kind:'boxes',observation:{type:'model-estimate',provider:null,target,status:receipt.reported>receipt.mapped?'partial-mapping':items.length?'reported-matches':'no-matches-reported',reported:receipt.reported,mapped:receipt.mapped},source:{attachmentId:source.id,width:w,height:h,coordinateFrame:'stored-raster-pixels'},items}
  }
  return undefined
}
export function createEvidenceBindings(){
  const records=new Map()
  return {
    capture(tool,result,source,session,args,receipt){
      if(!source||!stillCurrent(projection(session),source)||typeof result!=='string')return result
      let value;try{value=JSON.parse(result)}catch{return result}
      const data=observation(tool,value,source,args,receipt)
      if(!data)return result
      const ref='ve:'+randomUUID()
      records.set(ref,{ref,tool,source,data})
      while(records.size>MAX_RECORDS)records.delete(records.keys().next().value)
      return JSON.stringify({...value,evidenceRef:ref})
    },
    execute(args,session){
      const refs=projection(session)
      if(!refs)return error('VISION_EVIDENCE_UNAVAILABLE')
      // Expire revoked sources before either inventory or retrieval. No old images or artifact path reauthorization.
      for(const [id,row] of records)if(!stillCurrent(refs,row.source))records.delete(id)
      if(args?.operation==='list'){
        return JSON.stringify({ok:true,scope:'current-turn',records:[...records.values()].map(row=>({
          ref:row.ref,tool:row.tool,kind:row.data.kind,observation:row.data.observation,source:row.data.source,count:row.data.items.length,
        }))})
      }
      if(args?.operation==='read'&&typeof args.ref==='string'&&REF.test(args.ref)){
        const row=records.get(args.ref);if(!row)return error('VISION_EVIDENCE_EXPIRED')
        if(args.number!==undefined){
          if(!uint(args.number)||args.number<1||args.number>row.data.items.length)return error('VISION_EVIDENCE_UNKNOWN_ITEM')
          const item=row.data.items[args.number-1]
          return JSON.stringify({ok:true,ref:row.ref,tool:row.tool,kind:row.data.kind,observation:row.data.observation,source:row.data.source,item,
            cropArgs:{image:row.source.id,region:(item.box??[item.x,item.y,item.x+1,item.y+1]).join(',')}})
        }
        return JSON.stringify({ok:true,ref:row.ref,tool:row.tool,...row.data})
      }
      return error('VISION_EVIDENCE_INVALID_REQUEST')
    },
  }
}
export const evidenceToolDefinition={
  name:'vision_evidence',
  description:'Read typed ground/detect observations produced earlier in this current turn, without another model call. operation=list returns compact inventory. operation=read accepts a ref and optional item number to get original stored-raster box and vision_crop arguments. References expire at turn boundary or when the source leaves current Session user messages.',
  parameters:{type:'object',properties:{operation:{type:'string',enum:['list','read']},ref:{type:'string'},number:{type:'integer',minimum:1}},required:['operation'],additionalProperties:false},
  output:{schema:{type:'string'},render:(_a,v)=>[{type:'text',text:v}]},
  async execute(){return error('VISION_EVIDENCE_UNAVAILABLE')},
}
