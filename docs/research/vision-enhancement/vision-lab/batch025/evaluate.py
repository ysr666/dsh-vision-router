"""Matched empirical Pareto front, deployment success and missing-cost diagnostics."""
import argparse,collections,json,math,random,statistics
from pathlib import Path
from fixtures import dump
def lines(p):return [json.loads(x) for x in p.read_text().splitlines()] if p.exists() else []
def percentile(xs,p):
    if not xs:return None
    s=sorted(xs);i=(len(s)-1)*p;lo=int(i);return s[lo]+(s[min(lo+1,len(s)-1)]-s[lo])*(i-lo)
def dominance(a,b,keys):
    va=[-a['accuracy']]+[a[k] for k in keys];vb=[-b['accuracy']]+[b[k] for k in keys]
    return all(x<=y for x,y in zip(va,vb)) and any(x<y for x,y in zip(va,vb))
def bootstrap(pairs,seed=20261217,B=2000):
    # Cluster by original source ID, not variants. This pilot is exploratory.
    groups=collections.defaultdict(list)
    for group,x,y in pairs:groups[group].append(y-x)
    if len(groups)<8:return None
    g=list(groups.values());rng=random.Random(seed);draw=[]
    for _ in range(B):
        a=[v for _ in g for v in rng.choice(g)];draw.append(statistics.mean(a)*100)
    return [percentile(draw,.025),percentile(draw,.975)]
def evaluate(root):
    cfg=json.loads((root/'config.json').read_text());rows=lines(root/'tasks.jsonl');calls=lines(root/'calls.jsonl');intents=lines(root/'intents.jsonl')
    expected={j['job_id']:j for j in cfg['jobs']};by={r['job_id']:r for r in rows}
    assert len(by)==len(rows) and set(by)<=set(expected)
    assert all(r['mode']==cfg['mode'] and r['arm']==expected[r['job_id']]['arm'] for r in rows)
    assert [x['attempt'] for x in intents]==list(range(1,len(intents)+1))
    assert len({c['attempt'] for c in calls})==len(calls)
    assert all(1<=c['attempt']<=len(intents) and c['job_id']==intents[c['attempt']-1]['job_id'] for c in calls)
    status=collections.Counter(r['status'] for r in rows)
    report={'mode':cfg['mode'],'planned':len(expected),'recorded':len(rows),'unrecorded':len(expected)-len(rows),'status':dict(status),'attempt_records':len(intents),'response_records':len(calls),'unresolved':len(intents)-len(calls),'known_usage_calls':sum(c.get('usage') is not None for c in calls),'missing_usage_calls':sum(c.get('usage') is None for c in calls),'arm_coverage':{},'frontiers':[],'limitations':['Costs exclude unmeasured billing, GPU energy and external host CPU/RSS; those are null, not zero. Process peak RSS is cumulative, not isolated per-task peak.','Mock output does not estimate model efficacy, tokens or model cost.','Failed/unanswered and blocked cases reported separately; complete-pair front excludes them; intention-to-treat includes all planned jobs.']}
    arms=sorted({j['arm'] for j in expected.values()})
    for a in arms:
        ar=[r for r in rows if r['arm']==a];n=sum(j['arm']==a for j in expected.values());ok=[r for r in ar if r['status']=='ok']
        report['arm_coverage'][a]={'planned':n,'recorded':len(ar),'status':dict(collections.Counter(r['status'] for r in ar)),'strict_correct':sum(r['score']['correct'] for r in ok) if cfg['mode']=='live' else None,'itt_success':sum(r['score']['correct'] for r in ok)/n if cfg['mode']=='live' else None,'wall_p50_ms':percentile([r['end_to_end_ms'] for r in ok],.5),'wall_p95_ms':percentile([r['end_to_end_ms'] for r in ok],.95),'local_cpu_ms':sum(r['local_cpu_ms'] for r in ar),'host_cpu_ms':None,'gpu_ms':None,'energy_j':None,'billing':None,'stale_evidence_rate':None,'evidence_precision_recall':None,'unseen_composition_success':None,'setup_cost':json.loads((root/'setup.json').read_text()) if (root/'setup.json').exists() else None}
    if cfg['mode']!='live':return report
    # Only compare all selected arms on the same complete source set.
    if 'A0' not in arms:return report
    categories=sorted({r['category'] for r in rows})
    for category in ['ALL']+categories:
        cases=collections.defaultdict(dict)
        for r in rows:
            if r['status']=='ok' and r['usage'] is not None and (category=='ALL' or r['category']==category):cases[r['case_id']][r['arm']]=r
        matched=[d for d in cases.values() if set(arms)<=set(d)]
        if not matched:continue
        points=[]
        for a in arms:
            rs=[d[a] for d in matched];b=[d['A0'] for d in matched];n=len(rs)
            t=statistics.mean(r['usage']['total_tokens'] for r in rs);bt=statistics.mean(r['usage']['total_tokens'] for r in b)
            acc=statistics.mean(r['score']['correct'] for r in rs);bacc=statistics.mean(r['score']['correct'] for r in b)
            wall=statistics.mean(r['end_to_end_ms'] for r in rs)
            points.append({'arm':a,'n':n,'accuracy':acc,'accuracy_delta_pp':100*(acc-bacc),'mean_tokens':t,'token_delta_pct':100*(t/bt-1) if bt else None,'mean_end_to_end_ms':wall,'mean_local_cpu_ms':statistics.mean(r['local_cpu_ms'] for r in rs),'mean_model_requests':statistics.mean(r['model_requests'] for r in rs),'fixes':sum(not x['score']['correct'] and y['score']['correct'] for x,y in zip(b,rs)),'regressions':sum(x['score']['correct'] and not y['score']['correct'] for x,y in zip(b,rs)),'paired_accuracy_delta_95ci_pp':bootstrap([(r['source_group'],int(x['score']['correct']),int(r['score']['correct'])) for x,r in zip(b,rs)])})
        for p in points:
            p['pareto_2d']=not any(dominance(q,p,['mean_tokens']) for q in points if q is not p)
            p['pareto_3d']=not any(dominance(q,p,['mean_tokens','mean_end_to_end_ms']) for q in points if q is not p)
        report['frontiers'].append({'category':category,'n':len(matched),'arms':arms,'points':points})
    return report
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('run',type=Path);a=ap.parse_args();r=evaluate(a.run);dump(a.run/'evaluation.json',r);print(json.dumps({k:v for k,v in r.items() if k not in ('arm_coverage','frontiers','limitations')},indent=2))
