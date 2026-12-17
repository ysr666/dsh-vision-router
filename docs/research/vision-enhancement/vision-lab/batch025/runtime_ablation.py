"""Actual local-only runtime ablation. No model or efficacy claim."""
import json,statistics,time,collections
from fixtures import ROOT,verify,dump
from evidence import Runtime,canonical
from routing import deterministic
from benchmark import cpu_ms
def run():
    cs,_,_=verify(ROOT/'frozen');rows=[]
    for c in cs:
        p=deterministic(c['question'])['plan']
        if not p:continue
        source=(ROOT/'frozen/assets'/c['asset']).read_bytes()
        cache={}
        a=None
        for mode,full in [('cold_full',True),('warm_reduced',False),('cold_reduced',False)]:
            t=time.perf_counter();cpu=cpu_ms()
            rt=Runtime(source,c['case_id'],cache if mode!='cold_reduced' else {})
            ev=rt.execute(p,full=full)
            reduced=[v for v in ev if v['id'] in p['outputs']]
            if a is None:a=reduced
            else:assert a==reduced,'cache or reduction changed evidence'
            rows.append({'case_id':c['case_id'],'category':c['category'],'mode':mode,'wall_ms':(time.perf_counter()-t)*1000,'cpu_ms':cpu_ms()-cpu,'nodes':len(rt.trace),'hits':rt.hits,'text_bytes':len(canonical(ev).encode()),'crop_bytes':sum(map(len,rt.images.values()))})
    by=collections.defaultdict(list)
    for r in rows:by[r['mode']].append(r)
    summary={k:{'n':len(v),'mean_wall_ms':statistics.mean(r['wall_ms'] for r in v),'mean_cpu_ms':statistics.mean(r['cpu_ms'] for r in v),'mean_text_bytes':statistics.mean(r['text_bytes'] for r in v),'cache_hits':sum(r['hits'] for r in v),'nodes':sum(r['nodes'] for r in v)} for k,v in by.items()}
    dump(ROOT/'runtime-ablation.json',{'mode':'local-only','rows':rows,'summary':summary,'limitations':'Development fixtures, repeated in fixed order. Text bytes are not tokens. No model cost or efficacy claims.'})
    print(json.dumps(summary,indent=2))
if __name__=='__main__':run()
