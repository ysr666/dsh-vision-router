"""Render real measured coordinates; never plot mock efficacy."""
import argparse,csv,html,json
from pathlib import Path
def render(report,output):
    e=html.escape
    body=['<!doctype html><html lang="en"><meta charset="utf-8"><title>Vision Lab 025</title><style>body{max-width:1050px;margin:30px auto;padding:16px;font:15px system-ui;color:#1f2937}table{border-collapse:collapse;width:100%;font-size:13px}td,th{border-bottom:1px solid #ddd;padding:8px;text-align:right}td:first-child{text-align:left}svg{max-width:800px;width:100%}section{margin:25px 0;border-top:1px solid #ddd}</style><h1>Vision Lab 025 — measured architecture comparison</h1>']
    body.append('<p>Mode: '+e(report['mode'])+'; '+str(report['recorded'])+'/'+str(report['planned'])+' task records. '+e(str(report['status']))+'</p>')
    body.append('<p>'+e(' '.join(report['limitations']))+'</p>')
    if not report['frontiers']:body.append('<p>No comparable live complete pairs. No model Pareto plot is issued.</p>')
    allrows=[]
    for sl in report['frontiers']:
        ps=sl['points'];allrows.extend(dict(category=sl['category'],**p) for p in ps)
        xs=[p['token_delta_pct'] for p in ps if p['token_delta_pct'] is not None]+[0];ys=[p['accuracy_delta_pp'] for p in ps]+[0]
        xmin,xmax=min(xs),max(xs);ymin,ymax=min(ys),max(ys);dx=max(5,(xmax-xmin)*.12);dy=max(5,(ymax-ymin)*.12)
        xmin-=dx;xmax+=dx;ymin-=dy;ymax+=dy
        x=lambda v:70+(v-xmin)/(xmax-xmin)*680
        y=lambda v:25+(ymax-v)/(ymax-ymin)*255
        body.append('<section><h2>'+e(sl['category'])+' / '+str(sl['n'])+' matched sources</h2><svg viewBox="0 0 790 335" role="img" aria-label="Measured accuracy and token frontier">')
        for xa,xb,ya,yb,col in [(xmin,0,0,ymax,'#e6f4eb'),(0,xmax,0,ymax,'#fff3dd'),(xmin,0,ymin,0,'#edf2f7'),(0,xmax,ymin,0,'#fee9e7')]:
            body.append(f'<rect x="{x(xa)}" y="{y(yb)}" width="{x(xb)-x(xa)}" height="{y(ya)-y(yb)}" fill="{col}"/>')
        for i in range(6):
            a=xmin+(xmax-xmin)*i/5;b=ymin+(ymax-ymin)*i/5
            body.append(f'<path d="M{x(a)} 25V280 M70 {y(b)}H750" stroke="#d1d5db"/><text x="{x(a)}" y="298" font-size="10" text-anchor="middle">{a:.1f}%</text><text x="62" y="{y(b)+3}" font-size="10" text-anchor="end">{b:.1f}</text>')
        body.append(f'<path d="M{x(0)} 25V280 M70 {y(0)}H750" stroke="#64748b" stroke-dasharray="4 4"/><text x="410" y="325" text-anchor="middle" font-size="13">Total token change (%) →</text><text transform="translate(16 150) rotate(-90)" text-anchor="middle" font-size="13">Accuracy change (pp) →</text>')
        front=sorted((p['token_delta_pct'],p['accuracy_delta_pp']) for p in ps if p['pareto_2d'] and p['token_delta_pct'] is not None)
        if len(front)>1:body.append('<polyline points="'+' '.join(f'{x(a)},{y(b)}' for a,b in front)+'" stroke="#087f5b" stroke-dasharray="4 4" fill="none"/>')
        for i,p in enumerate(ps):
            if p['token_delta_pct'] is None:continue
            px,py=x(p['token_delta_pct']),y(p['accuracy_delta_pp']);c='#087f5b' if p['pareto_2d'] else '#94a3b8'
            body.append(f'<g><title>{e(p["arm"])}: {p["accuracy"]:.3f}, {p["mean_tokens"]:.1f} tokens</title><circle cx="{px}" cy="{py}" r="5" fill="{c}" stroke="white"/><text x="{px+7}" y="{py-6-(i%3)*10}" font-size="11">{e(p["arm"])}</text></g>')
        body.append('</svg><table><thead><tr><th>Arm</th><th>Accuracy</th><th>Mean tokens</th><th>Mean e2e ms</th><th>Local CPU ms</th><th>Model calls</th><th>Fix/regress</th><th>2D/3D front</th></tr></thead><tbody>')
        for p in ps:
            body.append(f'<tr><td>{e(p["arm"])}</td><td>{p["accuracy"]:.1%}</td><td>{p["mean_tokens"]:.1f}</td><td>{p["mean_end_to_end_ms"]:.0f}</td><td>{p["mean_local_cpu_ms"]:.1f}</td><td>{p["mean_model_requests"]:.1f}</td><td>{p["fixes"]}/{p["regressions"]}</td><td>{p["pareto_2d"]}/{p["pareto_3d"]}</td></tr>')
        body.append('</tbody></table></section>')
    output.mkdir(exist_ok=True)
    (output/'pareto.html').write_text(''.join(body)+'</html>')
    if allrows:
        with (output/'metrics.csv').open('w',newline='') as f:
            w=csv.DictWriter(f,fieldnames=list(allrows[0]),lineterminator="\n");w.writeheader();w.writerows(allrows)
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('run',type=Path);a=ap.parse_args();render(json.loads((a.run/'evaluation.json').read_text()),a.run)
