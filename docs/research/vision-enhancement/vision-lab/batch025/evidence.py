"""Bounded local visual operations; model plans are data, never executable code."""
import collections, hashlib, io, json, math, os, re, shutil, subprocess, tempfile, time
from pathlib import Path
import numpy as np
from PIL import Image
from fixtures import COLORS

VERSION='025.2'
MAX_NODES=12
MAX_PIXELS=4000000
MAX_OUTPUT_BYTES=64000
class InvalidPlan(ValueError):pass
def canonical(x):return json.dumps(x,sort_keys=True,separators=(',',':'),allow_nan=False)
def digest(b):return hashlib.sha256(b).hexdigest()
def integer(v,lo,hi):
    if type(v)!=int or not lo<=v<=hi:raise InvalidPlan('invalid integer')
    return v
def string(v,limit=100):
    if not isinstance(v,str) or not v or len(v)>limit:raise InvalidPlan('invalid string')
    return v
def fields(v,expected):
    if not isinstance(v,dict) or set(v)!=set(expected):raise InvalidPlan('invalid fields')
def color(v):
    if v not in COLORS:raise InvalidPlan('unknown color')
    return v
def source_box(b,w,h):
    if not isinstance(b,list) or len(b)!=4 or any(type(x)!=int for x in b):raise InvalidPlan('invalid box')
    if not (0<=b[0]<b[2]<=w and 0<=b[1]<b[3]<=h):raise InvalidPlan('box out of bounds')
    return b
def components(im,c):
    """Four-connected run-length components, using observed pixels only."""
    rgb=np.asarray(im,dtype=np.int16);mask=np.max(np.abs(rgb-np.array(COLORS[c])),axis=2)<=12
    runs=[];parent=[];prev=[]
    def find(a):
        while parent[a]!=a:parent[a]=parent[parent[a]];a=parent[a]
        return a
    def join(a,b):
        a,b=find(a),find(b)
        if a!=b:parent[b]=a
    for y,row in enumerate(mask):
        x=np.flatnonzero(np.diff(np.r_[False,row,False].astype(np.int8)))
        cur=[]
        for l,r in zip(x[::2],x[1::2]):
            l,r=int(l),int(r);idx=len(runs)
            if idx>=50000:raise InvalidPlan('component complexity cap')
            runs.append((y,l,r));parent.append(idx);cur.append((l,r,idx))
        k=0
        for l,r,i in cur:
            while k<len(prev) and prev[k][1]<=l:k+=1
            j=k
            while j<len(prev) and prev[j][0]<r:
                join(i,prev[j][2]);j+=1
        prev=cur
    acc={}
    for i,(y,l,r) in enumerate(runs):
        a=acc.setdefault(find(i),[0,0,0,l,y,r,y+1]);n=r-l
        a[0]+=n;a[1]+=n*(l+r-1)/2;a[2]+=n*y
        a[3]=min(a[3],l);a[4]=min(a[4],y);a[5]=max(a[5],r);a[6]=max(a[6],y+1)
    out=[{'color':c,'pixels':a[0],'center':[round(a[1]/a[0],3),round(a[2]/a[0],3)],'bbox':a[3:]} for a in acc.values() if a[0]>=20]
    if len(out)>256:raise InvalidPlan('too many components')
    return sorted(out,key=lambda x:(x['center'][1],x['center'][0]))
def ocr(im):
    binary=shutil.which('tesseract')
    if not binary:raise RuntimeError('tesseract unavailable')
    with tempfile.TemporaryDirectory(prefix='vl025-ocr-') as tmp:
        p=Path(tmp)/'input.png';im.save(p)
        r=subprocess.run([binary,str(p),'stdout','--psm','6','tsv'],capture_output=True,timeout=20,check=True)
    out=[]
    for line in r.stdout.decode('utf8',errors='replace').splitlines()[1:]:
        s=line.split('\t',11)
        if len(s)!=12 or not s[11].strip():continue
        x,y,w,h=map(int,s[6:10]);conf=float(s[10])
        if w>0 and h>0:out.append({'text':s[11][:120],'bbox':[x,y,x+w,y+h],'confidence':conf})
    if len(out)>512:raise InvalidPlan('OCR output cap')
    return out

# Input/return types form a small typed, topologically ordered DAG.
# All nodes operate on the same immutable authorized source.
OPS={
 'ocr':([],{},'words'),
 'components':([],{'color':color},'regions'),
 'match':(['words'],{'text':string},'boxes'),
 'crop_row':(['boxes'],{'pad':lambda v:integer(v,0,60)},'crop'),
 'span':(['regions'],{'axis':lambda v:v if v in ('x','y') else (_ for _ in ()).throw(InvalidPlan('axis'))},'span'),
 'ratio_interval':(['span','span'],{'reference_mm':lambda v:integer(v,1,10000),'uncertainty_px':lambda v:integer(v,0,5)},'interval'),
 'relative_right':(['regions','regions'],{},'count'),
 'peer':(['regions','regions','regions','regions'],{},'peer'),
}
def specs():
    return {k:{'input_types':v[0],'parameters':list(v[1]),'output_type':v[2]} for k,v in OPS.items()}
class Runtime:
    def __init__(self,source,scope,cache=None):
        # source is authorized by caller. No arbitrary paths from plans.
        self.source=bytes(source);self.hash=digest(self.source);self.scope=string(scope)
        with Image.open(io.BytesIO(self.source)) as im:
            if im.width*im.height>MAX_PIXELS:raise InvalidPlan('pixel budget')
            self.im=im.convert('RGB')
        self.cache={} if cache is None else cache
        self.trace=[];self.images={};self.hits=0;self.local_ms=0
    def validate(self,plan):
        fields(plan,('nodes','outputs'))
        nodes=plan['nodes'];outputs=plan['outputs']
        if not isinstance(nodes,list) or not 1<=len(nodes)<=MAX_NODES:raise InvalidPlan('node budget')
        if not isinstance(outputs,list) or not 1<=len(outputs)<=MAX_NODES:raise InvalidPlan('output budget')
        kinds={}
        for n in nodes:
            fields(n,('id','op','inputs','params'));nid=string(n['id'],32)
            if not re.fullmatch('[A-Za-z][A-Za-z0-9_]*',nid) or nid in kinds:raise InvalidPlan('node id')
            if n['op'] not in OPS:raise InvalidPlan('unsupported operation')
            ins,params,ret=OPS[n['op']]
            if not isinstance(n['inputs'],list) or len(n['inputs'])!=len(ins):raise InvalidPlan('arity')
            for ref,t in zip(n['inputs'],ins):
                if kinds.get(ref)!=t:raise InvalidPlan('dependency/type or forward reference')
            fields(n['params'],params)
            for k,fn in params.items():fn(n['params'][k])
            kinds[nid]=ret
        if any(not isinstance(x,str) or x not in kinds for x in outputs) or len(set(outputs))!=len(outputs):raise InvalidPlan('bad outputs')
    def execute(self,plan,full=False):
        self.validate(plan);nodes={n['id']:n for n in plan['nodes']};memo={}
        def need(nid):
            if nid in memo:return memo[nid]
            n=nodes[nid];deps=[need(x) for x in n['inputs']]
            key=digest(canonical([VERSION,self.scope,self.hash,n['op'],n['params'],[d['key'] for d in deps]]).encode())
            t=time.perf_counter()
            hit=key in self.cache
            if hit:value=self.cache[key];self.hits+=1
            else:
                value=self._op(n['op'],n['params'],[d['value'] for d in deps])
                self.cache[key]=value
            dt=(time.perf_counter()-t)*1000;self.local_ms+=dt
            item={'id':nid,'op':n['op'],'key':key,'source_sha256':self.hash,'dependencies':[d['key'] for d in deps],'value':value,'cache_hit':hit,'local_ms':dt}
            memo[nid]=item;self.trace.append(item);return item
        selected=[need(x) for x in plan['outputs']]
        records=list(memo.values()) if full else selected
        payload=[{k:v for k,v in r.items() if k not in ('local_ms','cache_hit')} for r in records]
        if len(canonical(payload).encode())>MAX_OUTPUT_BYTES:raise InvalidPlan('evidence serialization budget')
        # crop metadata is text, crop bytes transported separately, source remains original.
        self.images={}
        for r in records:
            if r['op']=='crop_row' and r['value'].get('bbox'):
                b=io.BytesIO();self.im.crop(r['value']['bbox']).save(b,format='PNG')
                self.images[r['key']]=b.getvalue()
        return payload
    def _op(self,op,p,a):
        if op=='ocr':return ocr(self.im)
        if op=='components':return components(self.im,p['color'])
        if op=='match':
            target=p['text'].upper()
            hits=[]
            # Only numeric suffixes of explicit NODE identifiers. Never
            # normalize the answer code. All colliding candidates are retained.
            for w in a[0]:
                text=w['text'].upper()
                mode='exact' if text==target else None
                if mode is None and re.fullmatch(r'NODE[0-9]+',target) and text.startswith('NODE') and len(text)==len(target):
                    tail=text[4:].translate(str.maketrans('SOILBZ','501182'))
                    if tail.isdigit() and 'NODE'+tail==target:mode='numeric_suffix_candidate'
                if mode:hits.append({'bbox':w['bbox'],'observed':w['text'],'match_mode':mode,'ocr_confidence':w['confidence']})
            return {'matches':hits,'query':p['text']}
        if op=='crop_row':
            matches=a[0]['matches']
            if len(matches)!=1:return {'bbox':None,'reason':'anchor absent or not unique','candidate_count':len(matches)}
            _,y,_,b=source_box(matches[0]['bbox'],*self.im.size)
            return {'bbox':[0,max(0,y-p['pad']),self.im.width,min(self.im.height,b+p['pad'])],'coordinate_space':'source pixels','anchor':matches[0],'warning':'candidate localization only; verify label in original pixels'}
        if op=='span':
            if len(a[0])!=2:return {'px':None,'reason':'requires two regions'}
            axis=0 if p['axis']=='x' else 1
            return {'px':abs(a[0][0]['center'][axis]-a[0][1]['center'][axis])}
        if op=='ratio_interval':
            x,y=a[0]['px'],a[1]['px'];e=p['uncertainty_px'];r=p['reference_mm']
            if x is None or y is None or y<=e:return {'mm':None,'reason':'reference missing or degenerate'}
            return {'mm':[max(0,x-e)/(y+e)*r,(x+e)/(y-e)*r],'uncertainty_px':e,'reference_mm':r}
        if op=='relative_right':
            if len(a[1])!=1:return {'count':None,'reason':'reference not unique'}
            x=a[1][0]['center'][0]
            return {'count':sum(r['center'][0]>x for r in a[0]),'reference_x':x}
        if op=='peer':
            left=sorted(a[0]+a[1],key=lambda r:r['center'][1]);right=sorted(a[2]+a[3],key=lambda r:r['center'][1])
            if not left or len(left)!=len(right) or any(abs(x['center'][1]-y['center'][1])>12 or x['center'][0]>=y['center'][0] for x,y in zip(left,right)):return {'review':[],'uncertain':True,'reason':'unmatched rows'}
            groups=collections.defaultdict(list)
            for i,(x,y) in enumerate(zip(left,right),1):groups[x['color']].append((i,y['color']))
            review=[];uncertain=False
            for rows in groups.values():
                c=collections.Counter(x[1] for x in rows);major,n=c.most_common(1)[0]
                if n<2 or n*2<=len(rows):uncertain=True;continue
                review.extend(i for i,col in rows if col!=major)
            return {'review':sorted(review),'uncertain':uncertain,'meaning':'statistical peers, not fault labels'}
        raise InvalidPlan(op)
