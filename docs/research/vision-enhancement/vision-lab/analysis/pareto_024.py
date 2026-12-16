"""Matched-case, baseline-normalized accuracy/cost diagnostics for Vision Lab 024.
Read-only on original experiment logs. Python standard library.
Only compare arms within a suite and the same complete group subset.
Failures are reported separately; no zero-cost imputation or cross-suite frontier.
"""
from pathlib import Path
import argparse, collections, csv, html, json, math, statistics
BASE={'001_prompt':'baseline','011_active':'native','012_faithfulness':'native','013_logic':'direct','014_spatial':'native','015_metrology':'native','017_anomaly':'direct','018_rules':'direct','019_chart':'direct','020_bitdepth':'display8','021_vector':'raster','022_temporal':'endpoints','023_fusion':'camera'}
# Oracle controls are not deployable candidates.
CONTROL={'013_logic':{'oracle'}}
def read(p):return json.loads(p.read_text())
def lines(p):return [json.loads(l) for l in p.read_text().splitlines() if l.strip()]
def dominates(a,b,costs):
    av=[-a['accuracy'],*[a[k] for k in costs]]
    bv=[-b['accuracy'],*[b[k] for k in costs]]
    return all(x<=y+1e-12 for x,y in zip(av,bv)) and any(x<y-1e-12 for x,y in zip(av,bv))
def analyze(run_dir,plan_path,guide=False):
    plan=read(plan_path);cfg=read(run_dir/'config.json');ids=set(cfg['job_ids'])
    assert len(ids)==len(cfg['job_ids'])
    groups=[(g,[j for j in g['jobs'] if j['id'] in ids]) for g in plan['groups']]
    groups=[(g,js) for g,js in groups if js]
    rows=lines(run_dir/'predictions.jsonl');by={r['job_id']:r for r in rows};assert len(by)==len(rows) and set(by)<=ids
    calls=lines(run_dir/'calls.jsonl');attempts=lines(run_dir/'attempts.jsonl')
    complete=[(g,js) for g,js in groups if all(j['id'] in by and by[j['id']]['status']=='ok' for j in js)]
    slices=collections.defaultdict(list)
    for g,js in complete:
        suite=g['suite'];slices[suite].extend(js)
        if guide:
            task=js[0].get('task')
            if task:slices[suite+'/'+task].extend(js)
    output=[]
    for key,js in sorted(slices.items()):
        su=key.split('/')[0];base=BASE.get(su)
        if not base:continue
        ca=collections.defaultdict(dict)
        for j in js:
            assert j['arm'] not in ca[j['case']], (key,j['case'],j['arm'])
            ca[j['case']][j['arm']]=by[j['id']]
        arms=sorted(set.intersection(*(set(x) for x in ca.values())))
        if base not in arms:continue
        cases=sorted(ca);n=len(cases)
        b=[ca[c][base] for c in cases]
        bacc=sum(r['correct'] for r in b)/n
        btoken=statistics.mean(r['total_tokens'] for r in b)
        blate=statistics.mean(r['request_elapsed_ms'] for r in b)
        points=[]
        for arm in arms:
            rs=[ca[c][arm] for c in cases]
            acc=sum(r['correct'] for r in rs)/n
            tokens=statistics.mean(r['total_tokens'] for r in rs)
            latency=statistics.mean(r['request_elapsed_ms'] for r in rs)
            full_arms=[j for g,jj in groups if g['suite']==su for j in jj if j['arm']==arm and ('/' not in key or j.get('task')==key.split('/')[1])]
            armids={j['id'] for j in full_arms}
            ac=[c for c in calls if c['job_id'] in armids]
            failed=sum(c['status']!='ok' for c in ac)
            points.append(dict(arm=arm,n=n,correct=sum(r['correct'] for r in rs),accuracy=acc,accuracy_delta_pp=(acc-bacc)*100,mean_tokens=tokens,token_delta_pct=(tokens/btoken-1)*100,mean_wall_ms=latency,wall_delta_pct=(latency/blate-1)*100,fixes=sum(not x['correct'] and y['correct'] for x,y in zip(b,rs)),regressions=sum(x['correct'] and not y['correct'] for x,y in zip(b,rs)),attempts=len(ac),failed_attempts=failed,attempt_failure_rate=failed/len(ac) if ac else None,control=arm in CONTROL.get(su,set())))
        eligible=[p for p in points if not p['control']]
        for p in points:
            p['pareto_accuracy_tokens']=not p['control'] and not any(dominates(q,p,['mean_tokens']) for q in eligible if q is not p)
            p['pareto_accuracy_tokens_latency']=not p['control'] and not any(dominates(q,p,['mean_tokens','mean_wall_ms']) for q in eligible if q is not p)
        output.append(dict(slice=key,baseline=base,cases=cases,n=n,points=points))
    return dict(run=run_dir.name,jobs_planned=len(ids),jobs_finished=len(rows),groups_planned=len(groups),groups_complete=len(complete),attempts=len(attempts),responses_recorded=len(calls),failed_attempts=sum(c['status']!='ok' for c in calls),unresolved_attempts=len(attempts)-len(calls),known_total_tokens=sum(c.get('total_tokens') or 0 for c in calls),missing_usage=sum(c.get('total_tokens') is None for c in calls),slices=output,notes=['Matched complete groups only; cost sums both active calls; excludes unknown failed-call usage and image preprocessing.','Accuracy is strict original scorer, not general VLM capability. Oracle controls excluded from fronts.','Token percentage is ratio of arithmetic means on the same cases. Wall time is successful Host turn wall time.','Attempt failure rate is reported over all attempted cases of each arm, not only completed pairs.','Empirical Pareto fronts are descriptive, not statistical confirmation. Related synthetic variants are not independent.'])
def chart(s):
    ps=s['points'];W,H=820,340;L,R,T,B=75,25,30,60
    xs=[p['token_delta_pct'] for p in ps]+[0];ys=[p['accuracy_delta_pp'] for p in ps]+[0]
    xmin,xmax=min(xs),max(xs);ymin,ymax=min(ys),max(ys)
    dx=max(10,(xmax-xmin)*.1);dy=max(5,(ymax-ymin)*.1)
    xmin-=dx;xmax+=dx;ymin-=dy;ymax+=dy
    x=lambda v:L+(v-xmin)/(xmax-xmin)*(W-L-R)
    y=lambda v:T+(ymax-v)/(ymax-ymin)*(H-T-B)
    e=html.escape;parts=[f'<svg viewBox="0 0 {W} {H}" role="img" aria-label="Matched accuracy versus token changes">']
    for xa,xb,ya,yb,c in [(xmin,0,0,ymax,'#e4f4e9'),(0,xmax,0,ymax,'#fff5df'),(xmin,0,ymin,0,'#edf2f7'),(0,xmax,ymin,0,'#fee9e7')]:
        parts.append(f'<rect x="{x(xa):.2f}" y="{y(yb):.2f}" width="{x(xb)-x(xa):.2f}" height="{y(ya)-y(yb):.2f}" fill="{c}"/>')
    for i in range(6):
        xx=xmin+i*(xmax-xmin)/5;yy=ymin+i*(ymax-ymin)/5
        parts.append(f'<path d="M{x(xx):.2f} {T}V{H-B} M{L} {y(yy):.2f}H{W-R}" stroke="#d1d5db" stroke-width=".6"/><text x="{x(xx):.2f}" y="{H-B+18}" text-anchor="middle" font-size="10">{xx:.0f}%</text><text x="{L-9}" y="{y(yy)+3:.2f}" text-anchor="end" font-size="10">{yy:.0f}</text>')
    parts.append(f'<path d="M{x(0):.2f} {T}V{H-B} M{L} {y(0):.2f}H{W-R}" stroke="#64748b" stroke-dasharray="4 4"/><text x="{(L+W-R)/2}" y="{H-12}" text-anchor="middle" font-size="13">Mean total token change vs baseline (%) →</text><text transform="translate(18 {(T+H-B)/2}) rotate(-90)" text-anchor="middle" font-size="13">Accuracy change (percentage points) →</text>')
    front=sorted({(p['token_delta_pct'],p['accuracy_delta_pp']) for p in ps if p['pareto_accuracy_tokens']})
    if len(front)>1:parts.append('<polyline points="'+ ' '.join(f'{x(a):.2f},{y(b):.2f}' for a,b in front)+'" fill="none" stroke="#087f5b" stroke-width="1.5" stroke-dasharray="5 3"/>')
    for i,p in enumerate(ps,1):
        px,py=x(p['token_delta_pct']),y(p['accuracy_delta_pp']);color='#087f5b' if p['pareto_accuracy_tokens'] else '#718096'
        if p['control']:color='#b7791f'
        parts.append(f'<g><title>{e(p["arm"])}: {p["correct"]}/{p["n"]}, token {p["token_delta_pct"]:+.1f}%, accuracy {p["accuracy_delta_pp"]:+.1f} pp</title><circle cx="{px:.2f}" cy="{py:.2f}" r="5" fill="{color}" stroke="white"/><text x="{px+6:.2f}" y="{py-6-(i%3)*8:.2f}" font-size="10" fill="#1f2937">{i}</text></g>')
    return ''.join(parts)+'</svg>'
def render(data):
    e=html.escape
    body=['<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Vision Lab 024 — measured Pareto frontiers</title><style>body{font:15px system-ui;max-width:1150px;margin:36px auto;padding:0 20px;color:#17212b}section{border-top:1px solid #cbd5e1;margin:24px 0;padding:16px 0}table{border-collapse:collapse;width:100%;font-size:13px}td,th{padding:7px;text-align:right;border-bottom:1px solid #e2e8f0}td:nth-child(2),th:nth-child(2){text-align:left}svg{width:100%;max-width:850px}.note{color:#475569}.front{font-weight:650;color:#087f5b}</style><h1>Vision Lab 024 — measured Pareto frontiers</h1>']
    for d in data:
        body.append(f'<h2>{e(d["run"])}</h2><p>{d["jobs_finished"]}/{d["jobs_planned"]} jobs; {d["groups_complete"]}/{d["groups_planned"]} complete groups; {d["attempts"]} attempts; {d["failed_attempts"]} failed; {d["unresolved_attempts"]} unresolved; {d["known_total_tokens"]:,} known tokens.</p>')
        for s in d['slices']:
            body.append(f'<section><h3>{e(s["slice"])} — {s["n"]} matched cases</h3><p class="note">Green = empirical accuracy/token Pareto front; gray = dominated; gold = oracle control (excluded). Zero lines are baseline. Hover points for values; numbered rows identify overlapping points.</p>'+chart(s))
            body.append('<table><thead><tr><th>#</th><th>Method</th><th>Correct</th><th>Δ accuracy (pp)</th><th>Mean tokens</th><th>Δ tokens</th><th>Mean wall ms</th><th>Fix/regress</th><th>Failures / attempts</th><th>2D / 3D front</th></tr></thead><tbody>')
            for i,p in enumerate(s['points'],1):
                f=lambda k: 'yes' if p[k] else '—'
                body.append(f'<tr><td>{i}</td><td class="{"front" if p["pareto_accuracy_tokens"] else ""}">{e(p["arm"])}</td><td>{p["correct"]}/{p["n"]}</td><td>{p["accuracy_delta_pp"]:+.1f}</td><td>{p["mean_tokens"]:.1f}</td><td>{p["token_delta_pct"]:+.1f}%</td><td>{p["mean_wall_ms"]:.0f}</td><td>{p["fixes"]}/{p["regressions"]}</td><td>{p["failed_attempts"]}/{p["attempts"]}</td><td>{f("pareto_accuracy_tokens")} / {f("pareto_accuracy_tokens_latency")}</td></tr>')
            body.append('</tbody></table></section>')
        body.append('<p class="note">'+e(' '.join(d['notes']))+'</p>')
    return ''.join(body)+'</html>'
def main():
    root=Path(__file__).resolve().parent
    ap=argparse.ArgumentParser();ap.add_argument('--guide',default='dsh024-guide-expanded-continuation');ap.add_argument('--out',default='pareto-024');a=ap.parse_args()
    d=[analyze(root/'dsh024-pilot-7xq2_oal',root.parent/'VisionLab-LocalTest/plan.json'),analyze(root/a.guide,root.parent/'VisionLab-GuideAblation/plan.json',True)]
    out=root/a.out;out.mkdir(exist_ok=True)
    (out/'metrics.json').write_text(json.dumps(d,indent=2)+'\n')
    (out/'index.html').write_text(render(d))
    with (out/'metrics.csv').open('w',newline='') as f:
        rs=[dict(cohort=x['run'],slice=s['slice'],baseline=s['baseline'],**p) for x in d for s in x['slices'] for p in s['points']]
        w=csv.DictWriter(f,fieldnames=list(rs[0]));w.writeheader();w.writerows(rs)
    print('Reports:',out,'slices',sum(len(x['slices']) for x in d),'rows',len(rs))
    for x in d:
        print(x['run'],x['jobs_finished'],x['groups_complete'])
        for s in x['slices']:
            print(s['slice'],s['n'],[(p['arm'],round(p['accuracy_delta_pp'],1),round(p['token_delta_pct'],1)) for p in s['points'] if p['pareto_accuracy_tokens']])
if __name__=='__main__':main()
