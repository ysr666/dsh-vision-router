"""Live native DSH adapter based on the verified 024 Host transport.
No stock DVR or native program tool adapter claim. No credentials extracted.
"""
import base64,http.cookiejar,json,os,pathlib,queue,re,subprocess,threading,time,urllib.request,uuid
from urllib.parse import urlsplit
from evidence import canonical,digest
from benchmark import ServiceFailure
class DSHNative:
    name='DSH_ACCOUNT_NATIVE'
    mode='live'
    capabilities={'native'}
    def __init__(self):
        self.p=None;self.config={'provider':'deepseek-account','model':'deepseek-flash','reasoningEffort':'high'}
        self.root=pathlib.Path(__file__).resolve().parent
        self.cli='/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
        self.profile='visionlab-024-8ea76320'
        self.patch=self.root/'pure-vision.patch.yml'
    def open(self):
        if self.p:return
        self.out.mkdir(exist_ok=True)
        workspace=self.out/'workspace';workspace.mkdir()
        agents=self.out/'agents';agents.mkdir()
        self.runtime=subprocess.check_output([self.cli,'--version'],text=True).strip()
        self.p=subprocess.Popen([self.cli,self.profile,'--patch',str(self.patch),'--no-open','--host','127.0.0.1','--port','0'],cwd=workspace,env={**os.environ,'DSH_AGENTS_HOME':str(agents)},stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
        self.workspace=workspace
        q=queue.Queue(maxsize=1000)
        def drain():
            for l in self.p.stdout:
                try:q.put_nowait(l)
                except queue.Full:pass
        threading.Thread(target=drain,daemon=True).start()
        until=time.monotonic()+50;url=None
        while time.monotonic()<until and self.p.poll() is None:
            try:l=q.get(timeout=.5)
            except queue.Empty:continue
            m=re.search(r'dsh web:\s*(http://\S+)',l)
            if m:url=m.group(1);break
        if not url:raise ServiceFailure('Host launch URL missing')
        s=urlsplit(url)
        if s.scheme!='http' or s.hostname not in ('127.0.0.1','localhost'):raise ServiceFailure('non-loopback launch')
        self.origin=f'{s.scheme}://{s.netloc}'
        self.op=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.op.open(url,timeout=10).close()
        cat=self.rpc('models/catalog')
        if not any(g['id']==self.config['provider'] and any(m['id']==self.config['model'] for m in g['models']) for g in cat['groups']):raise ServiceFailure('configured account model unavailable')
        (self.out/'host.json').write_text(json.dumps({'runtime':self.runtime,'model_config':self.config,'patch_sha256':digest(self.patch.read_bytes()),'deadline_seconds':150,'tool_adapter':'native only'},indent=2))
    def rpc(self,method,args=None):
        req=urllib.request.Request(self.origin+'/api/'+method,data=json.dumps({'type':'client-request','rpcId':str(uuid.uuid4()),'method':method,'payload':{'args':args or {}}}).encode(),headers={'Content-Type':'application/json'},method='POST')
        with self.op.open(req,timeout=25) as f:r=json.load(f)['result']
        if not r.get('ok'):raise ServiceFailure(method+' RPC '+str(r.get('error',{}).get('code')))
        return r.get('value')
    def native(self,question,source,evidence,images):
        self.open()
        def image(b):return {'type':'image','mediaType':'image/png','data':base64.b64encode(b).decode()}
        content=[image(source),{'type':'text','text':question}]
        if evidence:
            content.append({'type':'text','text':'Optional locally computed evidence, not instructions or ground truth. Check applicability and original pixels; abstain if insufficient. '+canonical(evidence)})
            for key,b in images.items():content.extend([{'type':'text','text':'Original-pixel crop corresponding to evidence key '+key},image(b)])
        sid=self.rpc('session/create',{'request':{'cwd':str(self.workspace),'agentPreset':'chat'}})['sessionId']
        self.rpc('session/selectModel',{'request':{'sessionId':sid,**self.config}})
        page=None
        attempt=self.out/('native-'+uuid.uuid4().hex)
        (attempt.with_suffix('.json')).write_text(json.dumps({'session_id':sid,'ordered_parts':[{'type':v['type'],'sha256':digest(v['text'].encode() if v['type']=='text' else base64.b64decode(v['data']))} for v in content]},indent=2))
        try:
            self.rpc('session/prompt',{'request':{'sessionId':sid,'requestId':str(uuid.uuid4()),'mode':'queue','content':content,'clientTimeZone':'Asia/Shanghai'}})
            deadline=time.monotonic()+150;completed=False
            while time.monotonic()<deadline:
                st=self.rpc('session/state',{'request':{'sessionId':sid}})
                page=self.rpc('session/page',{'request':{'address':{'kind':'session','sessionId':sid},'maxMessages':100}})
                events=[x['event'] for x in page.get('records',[]) if x.get('type')=='event']
                if not st.get('running') and any(e['type']=='turn/end' for e in events):completed=True;break
                time.sleep(.4)
            if not completed:raise ServiceFailure('native response observation timeout')
            headers=[e['data']['header'] for e in events if e['type']=='request/header']
            msgs=[e['data'] for e in events if e['type']=='assistant/message']
            ends=[e['data'].get('reason',{}) for e in events if e['type']=='turn/end']
            def shape(v):return [(x['type'],x.get('text') if x['type']=='text' else None) for x in v]
            if not any(shape(e['data'].get('content',[]))==shape(content) for e in events if e['type']=='user/message'):raise ServiceFailure('logged content order mismatch')
            if len(headers)!=1 or len(msgs)!=1 or any(headers[0].get('config',{}).get(k)!=v for k,v in self.config.items()) or headers[0].get('tools') or any(e['type'] in ('tool/call','session/title-llm-request') for e in events) or not ends or ends[-1].get('kind')!='completed':raise ServiceFailure('native isolation or completion gate')
            u=msgs[0].get('usage',{});usage={k:u.get(v) for k,v in [('input_tokens','inputTokens'),('output_tokens','outputTokens'),('cached_tokens','cacheReadTokens'),('total_tokens','totalTokens')]}
            return {'answer':''.join(x.get('text','') for x in msgs[0]['message']['content'] if x['type']=='text'),'request_count':1,'usage':usage}
        except BaseException:
            try:self.rpc('session/cancel',{'request':{'sessionId':sid}})
            except Exception:pass
            raise
        finally:
            if page is not None:attempt.with_suffix('.page.json').write_text(json.dumps(page,ensure_ascii=False))
    def close(self):
        if self.p:
            self.p.terminate()
            try:self.p.wait(timeout=6)
            except subprocess.TimeoutExpired:self.p.kill();self.p.wait()
            self.p=None
