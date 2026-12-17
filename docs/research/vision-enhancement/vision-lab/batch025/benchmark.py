"""Phase-A orchestration and strict separated accounting.
A1 must use the actual stock DVR, A2-A4 native tool adapter. Mock exercises
the contract only; it cannot yield model efficacy or model token estimates.
"""
import argparse, collections, hashlib, json, os, pathlib, resource, sys, time, uuid
from fixtures import verify, sha, dump, ROOT
from evidence import Runtime, InvalidPlan, canonical, specs
from routing import deterministic, Learned
ARMS={'A0':'native','A1':'stock_dvr','A2':'individual_tools','A3':'program_full','A4':'program_reduced','A5':'deterministic_preflight','A6':'learned_preflight'}
class Blocked(RuntimeError):pass
class Budget(RuntimeError):pass
class ServiceFailure(RuntimeError):pass
def append(path,obj):
    with path.open('a',encoding='utf8') as f:
        f.write(json.dumps(obj,ensure_ascii=False,allow_nan=False)+'\n');f.flush();os.fsync(f.fileno())
def cpu_ms():
    return 1000*sum(sum((u.ru_utime,u.ru_stime)) for u in (resource.getrusage(resource.RUSAGE_SELF),resource.getrusage(resource.RUSAGE_CHILDREN)))
def peak_rss_bytes():
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss*(1 if sys.platform=='darwin' else 1024)
def score(answer,truth,category):
    a=answer.strip()
    if category=='ui':valid=len(a)==8 and a.isascii() and a.isalnum()
    elif category=='geometry':valid=a in ('ABOVE','BELOW','UNKNOWN')
    elif category=='anomaly':valid=a in tuple(str(i) for i in range(1,7))+('UNKNOWN',)
    elif category=='compose':valid=a in tuple(str(i) for i in range(7))+('UNKNOWN',)
    elif category=='ordinary':valid=a.lower() in ('red','blue','green','amber')
    else:valid=a in ('ABOVE','BELOW','UNKNOWN','YES','NO') or a in tuple(str(i) for i in range(7))
    return {'valid':valid,'correct':valid and a.upper()==truth.upper()}
class Ledger:
    def __init__(self,out,mode,budget):
        self.out=out;self.mode=mode;self.budget=budget;self.count=0
    def invoke(self,job,phase,backend,fn):
        # Model call budgets apply per actual request, not per task. Backend
        # that hides internal calls must not claim comparable live accounting.
        if self.count>=self.budget:raise Budget('request budget exhausted')
        self.count+=1
        rec={'attempt':self.count,'job_id':job,'phase':phase,'mode':self.mode,'backend':backend.name}
        append(self.out/'intents.jsonl',rec)
        t=time.perf_counter()
        try:
            ans=fn()
            if self.mode=='live':
                if ans.get('request_count')!=1:raise ServiceFailure('backend did not prove single request')
                u=ans.get('usage',{})
                for k in ('input_tokens','output_tokens','total_tokens','cached_tokens'):
                    if type(u.get(k))!=int or u[k]<0:raise ServiceFailure('usage missing or invalid')
            rec.update(status='ok',usage=ans.get('usage'),request_count=ans.get('request_count'),elapsed_ms=(time.perf_counter()-t)*1000)
            append(self.out/'calls.jsonl',rec)
            return ans
        except BaseException as e:
            rec.update(status='error',usage=None,elapsed_ms=(time.perf_counter()-t)*1000,error=type(e).__name__+': '+str(e)[:240])
            append(self.out/'calls.jsonl',rec)
            raise
class MockBackend:
    """No model, no truth, no token estimates. Tests contract only."""
    name='MOCK_NO_MODEL'
    mode='mock'
    capabilities={'native','individual','program'}
    def native(self,question,source,evidence,images):
        return {'answer':'MOCK_NOT_SCORED','request_count':None,'usage':None}
    def plan(self,question,source,history,style):
        p=deterministic(question)['plan']
        if not p:return {'answer':'MOCK_NOT_SCORED','request_count':None,'usage':None}
        if style=='program':return {'plan':p,'request_count':None,'usage':None}
        i=len(history)
        if i<len(p['nodes']):return {'node':p['nodes'][i],'request_count':None,'usage':None}
        return {'answer':'MOCK_NOT_SCORED','request_count':None,'usage':None}
def record_usage(out,job):
    calls=[json.loads(l) for l in (out/'calls.jsonl').read_text().splitlines()] if (out/'calls.jsonl').exists() else []
    calls=[c for c in calls if c['job_id']==job]
    usage=[c['usage'] for c in calls if c['status']=='ok' and c.get('usage') is not None]
    return {'model_requests':sum(c.get('request_count') or 0 for c in calls if c['status']=='ok') if calls and all(c['status']=='ok' and c.get('request_count') is not None for c in calls) else None,'attempts':len(calls),'failed_attempts':sum(c['status']!='ok' for c in calls),'missing_usage':sum(c.get('usage') is None for c in calls),'usage':{k:sum(u[k] for u in usage) for k in ('input_tokens','output_tokens','total_tokens','cached_tokens')} if len(usage)==len(calls) and usage else None}
class Experiment:
    def __init__(self,backend,ledger):
        self.backend=backend;self.ledger=ledger;self.learned=Learned()
    def run(self,job,source,question):
        a=job['arm'];cap=self.backend.capabilities
        scope=job['job_id']+'-'+uuid.uuid4().hex[:8]
        rt=Runtime(source,scope);route='none';history=[];payload=[];images={}
        def request(phase,fn):return self.ledger.invoke(job['job_id'],phase,self.backend,fn)
        def native():
            if 'native' not in cap:raise Blocked('native transport unavailable')
            return request('answer',lambda:self.backend.native(question,source,payload,images))
        def planner(style):
            return request('plan_'+style,lambda:self.backend.plan(question,source,history,style))
        def execute_program(p,full):
            nonlocal payload,images
            payload=rt.execute(p,full=full);images=dict(rt.images)
        if a=='A0':r=native()
        elif a=='A1':
            # A stock DVR integration must execute its actual tools and audit
            # every internal main/aux model call; a mock is never a substitute.
            if 'stock_dvr' not in cap:raise Blocked('actual stock DVR adapter required')
            r=self.backend.stock(question,source,request)
        elif a=='A2':
            if 'individual' not in cap:raise Blocked('native individual-tool adapter required')
            nodes=[]
            for _ in range(13):
                r=planner('individual')
                if 'answer' in r:break
                if 'node' not in r:raise InvalidPlan('expected one operator')
                nodes.append(r['node']);execute_program({'nodes':nodes,'outputs':[nodes[-1]['id']]},False)
                history.append({'node':nodes[-1],'evidence':payload,'images':dict(images)})
            else:raise InvalidPlan('individual step limit')
        elif a in ('A3','A4','A5','A6'):
            p=None
            if a in ('A5','A6'):
                d=deterministic(question) if a=='A5' else self.learned.route(question)
                p=d['plan'];route=d['route']
                if route=='native':r=native();return r,rt,route,payload,images
            if p is None:
                if 'program' not in cap:raise Blocked('native program adapter required for fallback')
                r=planner('program')
                if 'answer' in r:return r,rt,'fallback_native',payload,images
                p=r.get('plan')
                if not p:raise InvalidPlan('missing program')
                route='program_fallback'
            execute_program(p,a=='A3')
            r=native()
        else:raise InvalidPlan('unknown arm')
        return r,rt,route,payload,images
def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--mode',choices=['mock','live'],required=True)
    ap.add_argument('--out',type=pathlib.Path,required=True)
    ap.add_argument('--budget',type=int,required=True)
    ap.add_argument('--arms',nargs='+',choices=tuple(ARMS),default=list(ARMS))
    ap.add_argument('--limit',type=int)
    ap.add_argument('--case',action='append')
    ap.add_argument('--authorize-account-calls',action='store_true')
    a=ap.parse_args()
    if a.budget<=0 or (a.limit is not None and a.limit<=0):ap.error('positive limits required')
    cases,truth,plan=verify(ROOT/'frozen')
    if a.mode=='live':
        if not a.authorize_account_calls:ap.error('explicit account-call authorization required')
        # No misleading simulated agent runs in a live primary cohort.
        from dsh_native import DSHNative
        backend=DSHNative()
    else:backend=MockBackend()
    out=a.out.resolve();out.mkdir(parents=True,exist_ok=False)
    jobs=[j for j in plan if j['arm'] in a.arms and (not a.case or j['case_id'] in a.case)][:a.limit]
    if not jobs:raise ValueError('no jobs selected')
    if a.mode=='live':backend.out=out/'host-private'
    dump(out/'config.json',{'mode':a.mode,'backend':backend.name,'capabilities':sorted(backend.capabilities),'plan_sha256':sha((ROOT/'frozen/plan.json').read_bytes()),'jobs':jobs,'request_budget':a.budget,'cache_state':'cold isolated per task','arm_definitions':ARMS})
    ledger=Ledger(out,a.mode,a.budget);ex=Experiment(backend,ledger);lookup={c['case_id']:c for c in cases}
    dump(out/'setup.json',{'router_training_ms':ex.learned.train_ms,'peak_rss_process_bytes':peak_rss_bytes(),'mode':a.mode})
    try:
        if a.mode=='live':
            t=time.perf_counter();cpu=cpu_ms();backend.open()
            dump(out/'setup.json',{'router_training_ms':ex.learned.train_ms,'host_setup_wall_ms':(time.perf_counter()-t)*1000,'host_setup_local_cpu_ms':max(0,cpu_ms()-cpu),'peak_rss_process_bytes':peak_rss_bytes(),'mode':a.mode})
        for j in jobs:
            c=lookup[j['case_id']];source=(ROOT/'frozen/assets'/c['asset']).read_bytes()
            t=time.perf_counter();cpu=cpu_ms();r={**j,'category':c['category'],'source_group':c['source_group'],'source_sha256':c['sha256'],'mode':a.mode,'cache_state':'cold','status':'blocked','score':None}
            stop=False
            try:
                answer,rt,route,payload,images=ex.run(j,source,c['question'])
                r.update(status='simulated' if a.mode=='mock' else 'ok',answer=answer['answer'],route=route,local_operator_ms=rt.local_ms,cache_hits=rt.hits,executed_nodes=len(rt.trace),unique_nodes=len({x['key'] for x in rt.trace}),evidence_text_bytes=len(canonical(payload).encode()),evidence_image_bytes=sum(map(len,images.values())),evidence_provenance=[{k:v for k,v in x.items() if k!='value'} for x in rt.trace])
                if a.mode=='live':r['score']=score(answer['answer'],truth[c['case_id']],c['category'])
            except Blocked as e:r.update(status='blocked',reason=str(e))
            except (Budget,ServiceFailure) as e:r.update(status='error',reason=str(e));stop=True
            except InvalidPlan as e:r.update(status='invalid_plan',reason=str(e))
            except Exception as e:r.update(status='error',reason=type(e).__name__+': '+str(e)[:240]);stop=a.mode=='live'
            r.update(end_to_end_ms=(time.perf_counter()-t)*1000,local_cpu_ms=max(0,cpu_ms()-cpu),peak_rss_process_bytes=peak_rss_bytes(),**record_usage(out,j['job_id']))
            append(out/'tasks.jsonl',r)
            print(j['job_id'],r['status'],r.get('route'),flush=True)
            if stop:break
    finally:
        if hasattr(backend,'close'):backend.close()
    print('RESULT_DIR',out,flush=True)
if __name__=='__main__':main()
