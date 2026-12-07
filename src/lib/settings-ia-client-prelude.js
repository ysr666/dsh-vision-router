import { injectClientCarrierHtml, injectClientStyleHtml, installClientScriptCarriers } from './client-script-carrier.js'
const CLIENT_MARK = 'data-vision-router-settings-ia'

export const SETTINGS_IA_CLIENT_PRELUDE = String.raw`(function(){
  'use strict';
  var TARGET='dsh-vision-router';
  var SECTION_ID='vision-router';

  function zh(){try{return String(document.documentElement.lang||'').toLowerCase().startsWith('zh');}catch(_){return true;}}
  function tx(cn,en){return zh()?cn:en;}
  function arr(value){return Array.isArray(value)?value:[];}
  function obj(value){return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}
  function hasOwn(value,key){return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.prototype.hasOwnProperty.call(value,key);}
  function same(a,b){try{return JSON.stringify(a)===JSON.stringify(b);}catch(_){return false;}}
  function bool(value){return value===true||value==='true';}
  function rpcValue(body){if(body&&typeof body==='object'&&body.result&&typeof body.result==='object')return body.result.ok===true?body.result.value:undefined;return body;}
  function localPage(){try{var location=window.location||{},host=String(location.hostname||'').toLowerCase(),protocol=String(location.protocol||'').toLowerCase();return(protocol==='dsh-app:'&&host==='app')||host==='localhost'||host.endsWith('.localhost')||host==='::1'||host==='[::1]'||/^127(?:\.\d{1,3}){3}$/.test(host);}catch(_){return false;}}
  function builtinRow(row){return !!row&&row.provider==='vision-http'&&typeof row.model==='string'&&row.model.indexOf('ovh/')===0;}
  function cloneRow(row,model){return {provider:String(row&&row.provider||''),model:String(model===undefined?(row&&row.model||''):model),fallbacks:[]};}
  function splitChain(value){var builtins=[],users=[];function push(row,model){var next=cloneRow(row,model);(builtinRow(next)?builtins:users).push(next);}arr(value).forEach(function(row){if(!row||typeof row!=='object')return;push(row,row.model);arr(row.fallbacks).forEach(function(fallback){if(typeof fallback==='string'&&fallback.trim())push(row,fallback.trim());});});return {builtins:builtins,users:users};}
  function chainUiRows(value){var rows=splitChain(value).users;return rows.length?rows:[{provider:'',model:'',fallbacks:[]}];}
  function canonicalChain(saved,rows){var builtins=splitChain(saved).builtins,users=[];arr(rows).forEach(function(row){var provider=String(row&&row.provider||'').trim(),model=String(row&&row.model||'').trim();if(!provider&&!model)return;users.push({provider:provider,model:model,fallbacks:[]});});if(users.length)return users.concat(builtins);if(builtins.length)return builtins;return [{provider:'vision-http',model:'ovh/Qwen3.5-397B-A17B',fallbacks:[]}];}
  function validChain(rows){return arr(rows).every(function(row){var p=String(row&&row.provider||'').trim(),m=String(row&&row.model||'').trim();return (!p&&!m)||(!!p&&!!m);});}
  function expandWrappers(value){var rows=[];arr(value).forEach(function(entry){if(!entry||typeof entry.provider!=='string'||!entry.provider)return;var models=arr(entry.models);if(models.length===0)rows.push({provider:entry.provider,model:''});else models.forEach(function(model){if(typeof model==='string'&&model)rows.push({provider:entry.provider,model:model});});});return rows.length?rows:[{provider:'',model:''}];}
  function collapseWrappers(rows){var merged=new Map();arr(rows).forEach(function(row){var provider=String(row&&row.provider||'').trim(),model=String(row&&row.model||'').trim();if(!provider)return;if(!merged.has(provider))merged.set(provider,new Set());var set=merged.get(provider);if(set===null)return;if(!model)merged.set(provider,null);else set.add(model);});return Array.from(merged.entries()).map(function(pair){return {provider:pair[0],models:pair[1]===null?[]:Array.from(pair[1])};});}
  function validWrapperRows(rows){return arr(rows).every(function(row){return !row||!row.model||!!row.provider;});}
  function canonicalGuidance(rows){return arr(rows).map(function(row){return {kind:String(row&&row.kind||'').trim(),text:String(row&&row.text||'').trim()};}).filter(function(row){return row.kind&&row.text;});}
  function validGuidance(rows){return arr(rows).every(function(row){var k=String(row&&row.kind||'').trim(),t=String(row&&row.text||'').trim();return (!k&&!t)||(!!k&&!!t);});}
  function modelName(group,model){if(!model)return '';var hit=arr(group&&group.models).find(function(item){return item&&item.id===model;});return hit&&hit.name&&hit.name!==model?hit.name+' ('+model+')':model;}
  // Host capability metadata is advisory, not a successful image-delivery test.
  // An explicit text-only Host input declaration takes precedence over inference.
  // Browser-only display preference; never changes network behavior.
  var EGRESS_NOTICE_KEY='dsh-vision-router:cloud-vision-notice-hidden:v1';
  function readEgressNoticeDismissed(){
    try{return window.localStorage&&window.localStorage.getItem(EGRESS_NOTICE_KEY)==='1';}
    catch(_){return false;}
  }
  function visionInputReadiness(capability,status){
    if(status!=='ready'||!capability||typeof capability!=='object')return 'unknown';
    if(capability.attemptable===false)return 'blocked';
    var declared=Array.isArray(capability.hostInputModalities)?capability.hostInputModalities:capability.inputModalities;
    if(Array.isArray(declared)&&declared.length&&!declared.includes('image'))return 'text-only';
    return capability.image===true?'evidence':'unknown';
  }
  function jsonEqual(left,right){if(left===right)return true;if(left===null||right===null||typeof left!=='object'||typeof right!=='object')return false;if(Array.isArray(left)||Array.isArray(right)){if(!Array.isArray(left)||!Array.isArray(right)||left.length!==right.length)return false;return left.every(function(value,index){return jsonEqual(value,right[index]);});}var lk=Object.keys(left),rk=Object.keys(right);if(lk.length!==rk.length)return false;return lk.every(function(key){return Object.prototype.hasOwnProperty.call(right,key)&&jsonEqual(left[key],right[key]);});}
  function canonicalProviders(value){return Array.isArray(value)?value.map(function(row){return row&&typeof row==='object'?Object.assign({},row,{fallbacks:row.fallbacks===undefined?[]:row.fallbacks}):row;}):value;}
  function readbackEqual(key,left,right){if(key==='providers')return jsonEqual(canonicalProviders(left),canonicalProviders(right));return jsonEqual(left,right);}

  function patchCopy(namespace,dictionaries){
    if(namespace!==SECTION_ID||!dictionaries||typeof dictionaries!=='object')return dictionaries;
    var next=Object.assign({},dictionaries);
    if(next.zh&&typeof next.zh==='object')next.zh=Object.assign({},next.zh,{
      quickStartTitle:'聊天模型和识图模型分开设置',
      quickStartBody:'聊天模型在聊天页选择；需要看图时点击输入框旁的「👁 识图」。这里仅设置负责读取图片的模型。',
      onboardingBody:'让正在使用的 AI 更好地理解图片。无需更换聊天模型；可以直接体验，也可以配置自己的识图模型。',
      onboardingStep1Title:'让你的 AI 更好地看图',
      onboardingStep1Body:'无需更换正在使用的聊天模型。纯文本模型可以借助 Vision Router 理解图片；原本能看图的模型也能获得 OCR、定位、裁剪等额外视觉工具。',
      onboardingStep2Title:'选择适合你的识图方式',
      onboardingStep2Body:'按需识图：需要时才调用视觉工具，减少额外请求。深度识图（1+x）：先整体观察，再围绕问题深入查证，可能增加耗时和用量。可随时在设置首页切换。',
      onboardingStep3Title:'选择视觉服务与数据流向',
      onboardingStep3Body:'可直接使用内置免费云端服务，也可添加 DSH 中的模型或连接 Ollama / LM Studio，三者可以共存。云端服务会将图片、裁剪内容和提示词发送到互联网；敏感材料请先确认仅本地视觉已生效；识图结果文字仍可能发送给云端聊天模型。',
      onboardingStep4Title:'开始第一次识图',
      onboardingStep4Body:'点击聊天输入框旁的「👁 识图」，上传一张非敏感图片并提问。添加自己的模型后可选做综合能力测评；智能选择默认开启，可随时关闭。不测评也能直接使用。',
      guideStep1Body:'聊天页输入框旁的模型选择器和「👁 识图」已经高亮。选择你平时使用的聊天模型；需要看图时点击「👁 识图」。选好后点击「下一步」。',
      guidePromptNavBody:'点击被高亮的「Vision Router」设置入口（或点「下一步」）。首页可以直接添加自己的模型、连接本地模型或保留免费服务。',
      guideChainTitle:'第 2 步 · 准备开始识图',
      guideChainBody:'可以保留免费视觉服务，也可以配置自己的模型。测评完全可选。保存需要的修改后，继续到聊天体验识图。'
    });
    if(next.en&&typeof next.en==='object')next.en=Object.assign({},next.en,{
      quickStartTitle:'Choose chat and vision models separately',
      quickStartBody:'Choose your chat model in the composer. When an image needs inspection, use the “👁 Vision” control beside the input. This page only chooses the models that read images.',
      onboardingBody:'Help your current AI understand images better. Keep your chat model; try vision directly or set up your own vision models.',
      onboardingStep1Title:'Help your AI see better',
      onboardingStep1Body:'Keep your current chat model. Vision Router helps text-only models understand images and gives native image-capable models extra tools such as OCR, locating and cropping.',
      onboardingStep2Title:'Choose how to inspect images',
      onboardingStep2Body:'On-demand vision calls tools only when needed. Deep vision (1+x) builds an overall view before investigating your question, which may add time and usage. Switch any time on the Settings home page.',
      onboardingStep3Title:'Choose vision services and understand privacy',
      onboardingStep3Body:'Use the built-in free cloud service, models configured in DSH, or Ollama / LM Studio connections; they can coexist. Cloud vision sends images, crops and prompts over the internet. For sensitive material, first verify Local-only vision is active; result text may still reach a cloud chat model.',
      onboardingStep4Title:'Try your first image',
      onboardingStep4Body:'Enable “👁 Vision” beside the composer, attach a non-sensitive image and ask a question. After adding your own models, capability testing is optional and smart selection is on by default and can be disabled at any time. You can use vision without testing.',
      guideStep1Body:'The chat-model selector and “👁 Vision” control beside the input are highlighted. Choose your normal chat model and use “👁 Vision” when an image needs inspection. Click Next when ready.',
      guidePromptNavBody:'Click the highlighted Vision Router settings entry (or press Next). Add your own models, connect a local model, or keep the free service on the home page.',
      guideChainTitle:'Step 2 · Ready to try vision',
      guideChainBody:'Keep the built-in service or configure your own models. Capability testing is optional. Save any changes and continue to try vision in chat.'
    });
    return next;
  }
  function wrapLocale(locale){if(!locale||(typeof locale!=='object'&&typeof locale!=='function'))return locale;return new Proxy(locale,{get:function(target,property){if(property==='define'){var define=Reflect.get(target,property,target);if(typeof define!=='function')return define;return function(namespace,dictionaries){return define.call(target,namespace,patchCopy(namespace,dictionaries));};}var value=Reflect.get(target,property,target);return typeof value==='function'?value.bind(target):value;}});}

  function fallbackCommit(scope,plan){
    var failures=[],landedFields=[];
    function inspect(item){var snap;try{snap=scope.getSnapshot();}catch(error){return {error:{field:item.key,operation:item.run.clear?'unset':'set',reason:'readback-error',detail:error&&error.message?error.message:String(error)}};}var user=snap&&snap.user,stored=hasOwn(user,item.key),ok=item.run.clear?!stored:stored&&readbackEqual(item.key,user[item.key],item.run.value);return {ok:ok,stored:stored};}
    function write(item){return item.run.clear?scope.unset(item.key):scope.set(item.key,item.run.value);}
    return (async function(){for(var p=0;p<plan.length;p+=1){var item=plan[p],operation=item.run.clear?'unset':'set',success=false,terminal;for(var attempt=0;attempt<2&&!success;attempt+=1){try{await write(item);}catch(error){terminal={field:item.key,operation:operation,reason:error&&error.code==='settings-conflict'?'settings-conflict':'write-error',detail:error&&error.message?error.message:String(error)};break;}var check=inspect(item);if(check.error){terminal=check.error;break;}if(check.ok){success=true;break;}if(attempt===0&&typeof scope.load==='function'){try{await scope.load();}catch(_){}check=inspect(item);if(check.error){terminal=check.error;break;}if(check.ok){success=true;break;}}terminal={field:item.key,operation:operation,reason:'readback-mismatch',detail:item.run.clear?'field remained present in the user layer':check.stored?'stored user-layer value differs from the requested value':'field is absent from the user layer'};}if(success)landedFields.push(item.key);else failures.push(terminal||{field:item.key,operation:operation,reason:'readback-mismatch',detail:'write did not become visible in the user layer'});}return {landed:failures.length===0,failed:failures.length!==0,landedFields:landedFields,failures:failures};})();
  }

  function makeComponent(React,helpers){
    helpers=helpers&&typeof helpers==='object'?helpers:{};
    var commitPlan=typeof helpers.commitSettingsPlan==='function'?function(scope,plan,drafts){return helpers.commitSettingsPlan(scope,plan,drafts);}:function(scope,plan){return fallbackCommit(scope,plan);};
    var parseLocal=typeof helpers.parseLocalProviderDraft==='function'?helpers.parseLocalProviderDraft:function(value,defaults){var input=obj(value),temperature=typeof input.temperature==='number'&&Number.isFinite(input.temperature)?Math.min(2,Math.max(0,input.temperature)):undefined,topP=typeof input.top_p==='number'&&Number.isFinite(input.top_p)?Math.min(1,Math.max(0,input.top_p)):undefined,maxTokens=Number.isInteger(input.maxTokens)?Math.min(32768,Math.max(256,input.maxTokens)):defaults.maxTokens,reasoningEffort=['provider_default','none','low','medium','high','max'].includes(input.reasoningEffort)?input.reasoningEffort:defaults.reasoningEffort;return Object.assign({enabled:input.enabled===true,baseURL:typeof input.baseURL==='string'&&input.baseURL.trim()?input.baseURL.trim():defaults.baseURL,model:typeof input.model==='string'&&input.model.trim()?input.model.trim():defaults.model,format:input.format==='anthropic'?'anthropic':input.format==='lmstudio'?'lmstudio':'openai',maxTokens:maxTokens,reasoningEffort:reasoningEffort},temperature===undefined?{}:{temperature:temperature},topP===undefined?{}:{top_p:topP});};
    return function VisionRouterSettingsIA(props){
      var scope=props&&props.scope;
      var subscribe=React.useMemo(function(){return scope&&typeof scope.subscribe==='function'?scope.subscribe.bind(scope):function(){return function(){};};},[scope]);
      var getSnapshot=React.useMemo(function(){return scope&&typeof scope.getSnapshot==='function'?scope.getSnapshot.bind(scope):function(){return undefined;};},[scope]);
      var snapshot=React.useSyncExternalStore(subscribe,getSnapshot);
      var pagePair=React.useState('general'),page=pagePair[0],setPage=pagePair[1];
      var draftsPair=React.useState({}),drafts=draftsPair[0],setDrafts=draftsPair[1];
      var chainPair=React.useState(undefined),chainDraft=chainPair[0],setChainDraft=chainPair[1];
      var wrapperPair=React.useState(undefined),wrapperDraft=wrapperPair[0],setWrapperDraft=wrapperPair[1];
      var guidancePair=React.useState(undefined),guidanceDraft=guidancePair[0],setGuidanceDraft=guidancePair[1];
      var savePair=React.useState({status:'idle'}),saveState=savePair[0],setSaveState=savePair[1];
      var catalogPair=React.useState({status:'idle',groups:[],failures:[]}),catalog=catalogPair[0],setCatalog=catalogPair[1];
      var openPair=React.useState({ollama:false,lmstudio:false,developer:false}),open=openPair[0],setOpen=openPair[1];
      var capsPair=React.useState({status:'idle',capabilities:{},builtinFallback:[],anonymousRpmPerModel:2}),caps=capsPair[0],setCaps=capsPair[1];
      var testPair=React.useState({status:'idle'}),testState=testPair[0],setTestState=testPair[1];
      var updatePair=React.useState({status:'idle'}),updateState=updatePair[0],setUpdateState=updatePair[1];
      var selfUpdatePair=React.useState({status:'idle'}),selfUpdateState=selfUpdatePair[0],setSelfUpdateState=selfUpdatePair[1];
      var actionPair=React.useState({status:'idle'}),actionState=actionPair[0],setActionState=actionPair[1];
      var ocrPair=React.useState({status:'idle'}),ocrState=ocrPair[0],setOcrState=ocrPair[1];
      var ocrFilePair=React.useState(undefined),ocrFile=ocrFilePair[0],setOcrFile=ocrFilePair[1];
      var egressStatePair=React.useState(readEgressNoticeDismissed()),egressDismissed=egressStatePair[0],setEgressDismissed=egressStatePair[1];
      var modelOffersPair=React.useState([]),modelOffers=modelOffersPair[0],setModelOffers=modelOffersPair[1];
      var modelSearchPair=React.useState(''),modelSearch=modelSearchPair[0],setModelSearch=modelSearchPair[1];
      var manualModelPair=React.useState(undefined),manualModel=manualModelPair[0],setManualModel=manualModelPair[1];
      var catalogGen=React.useRef?React.useRef(0):{current:0};
      var capsGen=React.useRef?React.useRef(0):{current:0};
      var h=React.createElement;
      function saveNoticeDisplay(hide){
        setEgressDismissed(hide);
        try{
          var store=window.localStorage;
          if(store){if(hide)store.setItem(EGRESS_NOTICE_KEY,'1');else store.removeItem(EGRESS_NOTICE_KEY);}
        }catch(_){}
      }

      function loadCatalog(){
        var generation=++catalogGen.current;
        setCatalog(function(previous){return {status:'loading',groups:previous&&previous.groups?previous.groups:[],failures:[]};});
        try{
          var connection=props&&typeof props.getConnection==='function'?props.getConnection():undefined;
          var models=connection&&connection.api&&connection.api.llm&&connection.api.llm.models;
          if(typeof models!=='function'){if(generation===catalogGen.current)setCatalog({status:'error',groups:[],failures:[],error:tx('连接服务不可用','Connection service unavailable')});return Promise.resolve();}
          return Promise.resolve(models.call(connection.api.llm,{})).then(function(body){if(generation!==catalogGen.current)return;var value=typeof helpers.unwrapModelsResult==='function'?helpers.unwrapModelsResult(body):rpcValue(body);var groups=value&&Array.isArray(value.groups)?value.groups:[],failures=value&&Array.isArray(value.failures)?value.failures:[];setCatalog({status:groups.length?'ready':failures.length?'error':'ready',groups:groups,failures:failures,error:groups.length||!failures.length?undefined:tx('模型目录加载失败','Model catalog failed')});},function(error){if(generation===catalogGen.current)setCatalog({status:'error',groups:[],failures:[],error:error&&error.message?error.message:String(error)});});
        }catch(error){if(generation===catalogGen.current)setCatalog({status:'error',groups:[],failures:[],error:error&&error.message?error.message:String(error)});return Promise.resolve();}
      }
      function loadCapabilities(silent){
        if(typeof fetch!=='function')return Promise.resolve();var generation=++capsGen.current;if(!silent)setCaps(function(previous){return {status:'loading',capabilities:previous&&previous.capabilities?previous.capabilities:{},builtinFallback:previous&&previous.builtinFallback?previous.builtinFallback:[],anonymousRpmPerModel:previous&&previous.anonymousRpmPerModel||2};});
        return fetch('/_dsh/vision-router/model-capabilities',{cache:'no-store'}).then(function(response){return response.json().catch(function(){return undefined;}).then(function(body){if(!response.ok)throw new Error(body&&body.error?body.error:'HTTP '+response.status);return body;});}).then(function(body){if(generation!==capsGen.current)return;setCaps({status:'ready',capabilities:body&&body.capabilities&&typeof body.capabilities==='object'?body.capabilities:{},builtinFallback:body&&Array.isArray(body.builtinFallback)?body.builtinFallback:[],anonymousRpmPerModel:body&&Number.isFinite(body.anonymousRpmPerModel)?body.anonymousRpmPerModel:2});},function(error){if(generation===capsGen.current)setCaps({status:'error',capabilities:{},builtinFallback:[],anonymousRpmPerModel:2,error:error&&error.message?error.message:String(error)});});
      }
      function invalidateCatalog(){catalogGen.current+=1;capsGen.current+=1;setCatalog({status:'idle',groups:[],failures:[]});setCaps({status:'idle',capabilities:{},builtinFallback:[],anonymousRpmPerModel:2});void loadCatalog();void loadCapabilities(false);}
      React.useEffect(function(){var disposed=false,stops=[];function refresh(){if(!disposed)invalidateCatalog();}void loadCatalog();void loadCapabilities(false);try{if(typeof helpers.subscribeCatalogInvalidations==='function')stops.push(helpers.subscribeCatalogInvalidations(props&&props.remote,refresh));else if(props&&props.remote&&typeof props.remote.$on==='function'){stops.push(props.remote.$on('llm/adapters-updated',refresh));stops.push(props.remote.$on('settings/document-updated',refresh));stops.push(props.remote.$on('credentials/updated',refresh));}}catch(_){}try{if(props&&typeof props.subscribeConnectionReset==='function')stops.push(props.subscribeConnectionReset(refresh));}catch(_){}return function(){disposed=true;catalogGen.current+=1;capsGen.current+=1;stops.forEach(function(stop){try{if(typeof stop==='function')stop();}catch(_){}});};},[props&&props.getConnection,props&&props.remote,props&&props.subscribeConnectionReset]);

      function refreshOptionalOcr(){
        if(!localPage()||typeof fetch!=='function')return Promise.resolve();
        setOcrState(function(previous){return {status:'loading',value:previous.value};});
        return fetch('/_dsh/vision-router/local-ocr',{cache:'no-store'}).then(function(response){
          return response.json().then(function(body){if(!response.ok||!body||body.ok!==true)throw Error(body&&body.error?body.error:'HTTP '+response.status);return body;});
        }).then(function(value){setOcrState({status:'ready',value:value});},function(error){setOcrState({status:'error',error:error&&error.message?error.message:String(error)});});
      }
      React.useEffect(function(){if(localPage())void refreshOptionalOcr();},[]);
      function runOptionalOcr(engine,action){
        var value=ocrState.value;
        if(!localPage()||!value||!value.token||ocrState.status!=='ready'||typeof fetch!=='function')return Promise.resolve();
        if(engine==='ppocrv6'&&action==='install'&&!ocrFile)return Promise.resolve();
        if(action==='download'&&(engine!=='ppocrv6'||!value.ppocrv6||value.ppocrv6.canDownload!==true))return Promise.resolve();
        if(action==='uninstall'){
          try{if(typeof window.confirm==='function'&&!window.confirm(tx('卸载此插件管理的 '+(engine==='ppocrv6'?'PP-OCRv6':'Tesseract')+' 文件？不会卸载系统其他软件。','Remove plugin-managed '+(engine==='ppocrv6'?'PP-OCRv6':'Tesseract')+' files? System-wide packages will be untouched.')))return Promise.resolve();}catch(_){}
        }
        setOcrState({status:'running',value:value});
        var headers={'x-dsh-vision-router-ocr-token':value.token};
        var file=engine==='ppocrv6'&&action==='install'?ocrFile:undefined;
        if(file)headers['content-type']='application/octet-stream';
        // A Host/plugin lifecycle reload can replace the OCR route's random token
        // while the settings card remains mounted. Retry only an explicit 403
        // token rejection: the Host rejects it before reading or mutating data.
        function postWithToken(token){
          var nextHeaders=Object.assign({},headers,{'x-dsh-vision-router-ocr-token':token});
          return fetch('/_dsh/vision-router/local-ocr?engine='+encodeURIComponent(engine)+'&action='+encodeURIComponent(action),{
            method:'POST',cache:'no-store',headers:nextHeaders,body:file
          }).then(function(response){return response.json().then(function(body){
            if(!response.ok||!body||body.ok!==true){
              var error=Error(body&&body.error?body.error:'HTTP '+response.status);
              error.httpStatus=response.status;
              throw error;
            }
            return body;
          });});
        }
        return postWithToken(value.token).catch(function(error){
          if(error.httpStatus!==403||error.message!=='invalid OCR operation token')throw error;
          return fetch('/_dsh/vision-router/local-ocr',{cache:'no-store'}).then(function(response){
            return response.json().then(function(body){
              if(!response.ok||!body||body.ok!==true||typeof body.token!=='string'||!body.token)
                throw Error('local OCR token refresh failed');
              return postWithToken(body.token);
            });
          });
        }).then(function(){if(action==='install')setOcrFile(undefined);return refreshOptionalOcr();},function(error){
          setOcrState({status:'error',value:value,error:error&&error.message?error.message:String(error)});
        });
      }
      function optionalOcrPanel(){
        var value=ocrState.value||{},tess=value.tesseract||{},pp=value.ppocrv6||{},busy=ocrState.status==='running'||value.busy===true,ready=ocrState.status==='ready',checking=ocrState.status==='loading'||ocrState.status==='idle';
        if(!localPage())return h('p',{className:'vr-hint'},tx('本地 OCR 管理仅可在运行 DSH 的本机打开。','Local OCR management is only available in the local DSH UI.'));
        function status(tone,copy){return h('p',{className:'vr-ia-ocr-status','data-vr-ocr-status':tone},h('span',{className:'vr-ia-ocr-dot','aria-hidden':true}),copy);}
        function action(label,disabled,run,primary){return h('button',{type:'button',className:'vr-btn'+(primary?' vr-btn-save':''),disabled:disabled||busy||!ready,onClick:run},label);}
        function row(id,name,metadata,detail,actions,extra){return h('div',{className:'vr-ia-ocr-engine','data-vr-ocr-engine':id,key:id},h('div',{className:'vr-ia-ocr-engine-row'},h('div',{className:'vr-ia-ocr-copy'},h('strong',null,name),metadata,detail?h('p',{className:'vr-hint'},detail):null),actions?h('div',{className:'vr-ia-ocr-actions'},actions):null),extra);}
        var tessStatus=checking?status('neutral',tx('检测中…','Checking…')):!ready&&!busy?status('neutral',tx('状态未知','Status unavailable')):tess.damaged?status('warning',tx('插件安装文件损坏','Plugin installation damaged')):tess.managedInstalled?status('ready',tx('插件版可用 · 中英文','Plugin copy ready · Chinese + English')):tess.systemInstalled?status('ready',tx('系统 Tesseract（简体中文＋英文）已可使用','System Tesseract ready · Chinese + English')):status('neutral',tx('未安装','Not installed'));
        var tessActions=tess.canUninstall===true?action(tx('卸载插件版','Remove plugin copy'),false,function(){void runOptionalOcr('tesseract','uninstall');},false):tess.canInstall===true?action(tx('安装 Tesseract','Install Tesseract'),false,function(){void runOptionalOcr('tesseract','install');},true):tess.systemInstalled&&!tess.damaged?h('span',{className:'vr-ia-ocr-meta'},tx('无需安装','No installation needed')):null;
        var ppStatus=checking?status('neutral',tx('检测中…','Checking…')):!ready&&!busy?status('neutral',tx('状态未知','Status unavailable')):pp.damaged?status('warning',tx('检测到插件管理的安装文件损坏','Managed installation damaged')):pp.installed?status('ready',tx('已安装 · 完整性已校验','Installed · Integrity verified')):!pp.supported?status('neutral',tx('此平台暂不支持','Not qualified for this platform')):status('neutral',tx('未安装','Not installed'));
        var ppRemove=pp.canUninstall===true?action(tx('卸载 PP-OCRv6','Remove PP-OCRv6'),false,function(){void runOptionalOcr('ppocrv6','uninstall');},false):null;
        var ppDownload=pp.onlineAvailable&&pp.canDownload===true?action(tx('下载并安装 PP-OCRv6','Download and install PP-OCRv6'),false,function(){void runOptionalOcr('ppocrv6','download');},true):null;
        var ppPrimary=pp.damaged&&ppRemove?ppRemove:ppDownload||(!pp.installed?ppRemove:null);
        var ppMore=pp.supported?h('details',{className:'vr-ia-ocr-more','data-vr-ocr-offline':'1'},h('summary',null,tx('离线安装与其他操作','Offline installation & other actions')),h('div',{className:'vr-ia-ocr-offline-body'},
          h('p',{className:'vr-hint'},tx('仅导入可信离线包（最大 64 MiB）。','Import only a trusted offline archive (up to 64 MiB).')),
          h('input',{key:ocrFile?'archive-selected':'archive-empty',className:'vr-input',type:'file',accept:'.tar.gz,.tgz,application/gzip','aria-label':tx('选择 PP-OCRv6 离线包','Choose PP-OCRv6 offline bundle'),disabled:busy||!ready,onChange:function(event){setOcrFile(event.target.files&&event.target.files[0]||undefined);}}),
          ocrFile?h('p',{className:'vr-hint'},tx('已选择：','Selected: ')+String(ocrFile.name||''),h('button',{type:'button',className:'vr-btn',disabled:busy,onClick:function(){setOcrFile(undefined);}},tx('清除','Clear'))):null,
          h('div',{className:'vr-ia-ocr-actions'},action(tx('安装所选离线包','Install selected bundle'),!ocrFile||ocrFile.size>64*1024*1024||pp.canInstallFromFile===false,function(){void runOptionalOcr('ppocrv6','install');},false),ppPrimary!==ppDownload?ppDownload:null,ppPrimary!==ppRemove?ppRemove:null)
        )):null;
        return h('div',{className:'vr-ia-subcard vr-ia-ocr-panel','data-vr-ocr-panel':'1'},
          h('div',{className:'vr-ia-ocr-heading'},h('h4',{className:'vr-ia-subtitle'},tx('本地文字识别','Local text recognition')),h('button',{type:'button',className:'vr-btn vr-ia-ocr-refresh',disabled:busy||checking,title:tx('刷新安装状态','Refresh installation status'),'aria-label':tx('刷新安装状态','Refresh installation status'),onClick:function(){void refreshOptionalOcr();}},h('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,'aria-hidden':true},h('path',{d:'M20 7v5h-5M4 17v-5h5M5.5 7a8 8 0 0 1 13-1L20 9M4 15l1.5 3a8 8 0 0 0 13-1',strokeLinecap:'round',strokeLinejoin:'round'})))),
          row('tesseract','Tesseract',tessStatus,tess.damaged?(tess.systemInstalled?tx('系统版仍可识别中英文；可卸载损坏的插件版。','System OCR still supports Chinese and English; remove the damaged plugin copy.'):tx('卸载插件版后可重新安装；系统版不受影响。','Remove the plugin copy before reinstalling; system packages are unaffected.')):null,tessActions,null),
          row('ppocrv6','PP-OCRv6',ppStatus,pp.damaged?tx('先卸载损坏的文件，再下载或导入可信安装包。','Remove damaged files, then download or import a trusted archive.'):ready&&pp.supported&&!pp.onlineAvailable&&!pp.installed?tx('此平台仅可导入可信离线包。','This platform supports trusted offline archives only.'):null,ppPrimary,ppMore),
          h('p',{className:'vr-hint vr-ia-ocr-fallback'},tx('本地引擎均为可选；未安装时按隐私设置回退到视觉模型，云端回退可能上传图片。','Both local engines are optional. OCR follows privacy settings when falling back to a vision model; cloud fallback may upload images.')),
          ocrState.status==='running'?h('p',{className:'vr-hint',role:'status'},tx('安装或卸载正在进行，请保持此页面打开。','Installation or removal in progress. Keep this page open.')):null,
          ocrState.status==='error'?h('p',{className:'vr-failed',role:'alert'},String(ocrState.error||tx('本地 OCR 操作失败','Local OCR operation failed'))):null
        );
      }
      function runTestConnection(){if(!localPage()||typeof fetch!=='function'||testState.status==='running')return Promise.resolve();setTestState({status:'running'});return fetch('/_dsh/vision-router/test-connection',{cache:'no-store'}).then(function(response){return response.json().catch(function(){return undefined;}).then(function(body){if(!response.ok)throw new Error(body&&body.error?body.error:'HTTP '+response.status);return body;});}).then(function(body){setTestState({status:'done',result:body||{ok:false,error:'empty response'}});},function(error){setTestState({status:'done',result:{ok:false,error:error&&error.message?error.message:String(error)}});});}
      function runUpdateCheck(force){if(!localPage()||typeof fetch!=='function'||updateState.status==='running')return Promise.resolve();setUpdateState({status:'running',result:updateState.result});return fetch('/_dsh/vision-router/update-check'+(force?'?force=1':''),{cache:'no-store'}).then(function(response){return response.json().catch(function(){return undefined;}).then(function(body){if(!response.ok)throw new Error(body&&body.error?body.error:'HTTP '+response.status);return body;});}).then(function(body){setUpdateState({status:'done',result:body});},function(error){setUpdateState({status:'done',result:{ok:false,error:error&&error.message?error.message:String(error)}});});}
      function runSelfUpdate(){var checked=updateState.result,auto=checked&&checked.autoUpdate;if(!localPage()||selfUpdateState.status==='running'||!checked||checked.ok!==true||checked.updateAvailable!==true||!auto||!auto.token)return Promise.resolve();try{if(typeof window.confirm==='function'&&window.confirm(tx('确认更新 Vision Router？更新完成后需要重启 DSH。','Update Vision Router? Restart DSH after the update.'))!==true)return Promise.resolve();}catch(_){}setSelfUpdateState({status:'running'});return fetch('/_dsh/vision-router/self-update',{method:'POST',cache:'no-store',headers:{'x-dsh-vision-router-update-token':auto.token}}).then(function(response){return response.json().catch(function(){return undefined;}).then(function(body){if(!response.ok||!body||body.ok!==true)throw new Error(body&&body.error?body.error:'HTTP '+response.status);return body;});}).then(function(body){setSelfUpdateState({status:'done',result:body});void runUpdateCheck(true);},function(error){setSelfUpdateState({status:'done',error:error&&error.message?error.message:String(error)});});}
      function openLogs(){if(!localPage()||typeof fetch!=='function')return Promise.resolve();setActionState({status:'running'});return fetch('/_dsh/vision-router/logs',{method:'POST',cache:'no-store'}).then(function(response){return response.json().catch(function(){return undefined;}).then(function(body){if(!response.ok||!body||body.ok!==true)throw new Error(body&&body.error?body.error:'HTTP '+response.status);return body;});}).then(function(){setActionState({status:'logs-opened'});},function(error){setActionState({status:'error',error:error&&error.message?error.message:String(error)});});}
      function requestDesktopPermission(){if(!localPage()||typeof fetch!=='function')return;try{void fetch('/_dsh/vision-router/request-screenshot-permission',{method:'POST',cache:'no-store'}).catch(function(){});}catch(_){}}
      function reportFailures(failures){if(!localPage()||typeof fetch!=='function'||!Array.isArray(failures)||!failures.length)return;try{void fetch('/_dsh/vision-router/settings-save-diagnostics',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({failures:failures.slice(0,24)})}).catch(function(){});}catch(_){}}

      if(!snapshot||snapshot.status!=='ready'){
        var loading=!snapshot||snapshot.status==='loading';
        var localFailure=snapshot&&snapshot.mode==='host';
        var disabled=snapshot&&snapshot.remoteDisabled===true;
        var reason=snapshot&&snapshot.remoteReason;
        var titleText=loading?tx('正在加载 Vision Router 设置…','Loading Vision Router settings…')
          :localFailure?tx('本地设置不可用','Local settings unavailable')
          :disabled?tx('远程设置未启用','Remote settings are not enabled')
          :reason==='namespace-unavailable'?tx('Vision Router 设置正在初始化','Vision Router settings are initializing')
          :tx('远程设置通道不可用','Remote settings channel unavailable');
        var bodyText=loading?tx('正在读取 Host 设置。','Reading Host settings.')
          :localFailure?tx('本地设置桥接未能读取配置，请检查 /_dsh/vision-router/local-settings 和插件加载状态。','The local settings bridge could not read configuration. Check /_dsh/vision-router/local-settings and the plugin lifecycle.')
          :disabled?tx('当前 DSH 连接未获得设置访问权限，请检查 Host 登录与授权。','This DSH connection does not have settings access. Check Host authentication and authorization.')
          :snapshot&&snapshot.remoteErrorCode==='remote-route-missing'?tx('远程设置路由返回 404；若使用 Nginx/Caddy，请同时转发 /vision-router-settings/*。','The remote settings route returned 404; if using Nginx/Caddy, proxy /vision-router-settings/* as well.')
          :tx('无法读取 Vision Router 的远程设置。请检查 DSH 登录状态、trusted host、反向代理和插件版本。','Vision Router remote settings could not be read. Check DSH authentication, trusted host, reverse proxy, and plugin version.');
        return h('div',{className:'vr-settings-ia-root','data-vr-settings-ia':'1'},
          h('div',{className:'vr-card vr-card-open vr-ia-card'},
            h('div',{className:'vr-body',style:{borderTop:0}},
              h('h3',{className:'vr-ia-title'},titleText),
              h('p',{className:'vr-hint'},bodyText),
              scope&&typeof scope.load==='function'&&!loading?h('button',{type:'button',className:'vr-btn',onClick:function(){void scope.load();}},tx('重试','Retry')):null)));
      }

      var saved=obj(snapshot.value),user=obj(snapshot.user),writable=snapshot.writable===true,saving=saveState.status==='saving',local=localPage();
      var baseGroups=(function(){var raw=arr(catalog.groups),filtered;if(typeof helpers.filterVisionBackendGroups==='function'){try{filtered=helpers.filterVisionBackendGroups(raw,caps.capabilities);}catch(_){filtered=undefined;}}if(!Array.isArray(filtered)){filtered=raw.map(function(group){if(!group||typeof group.id!=='string')return undefined;var models=arr(group.models).filter(function(model){if(!model||typeof model.id!=='string'||!model.id)return false;var cap=caps.capabilities&&caps.capabilities[group.id]?caps.capabilities[group.id][model.id]:undefined;return !(cap&&cap.attemptable===false);});return Object.assign({},group,{models:models});}).filter(function(group){return group&&group.models.length;});}var wrapper=typeof saved.wrapperRoute==='string'&&saved.wrapperRoute?saved.wrapperRoute:'deepseek-vision',chain=typeof saved.chainRoute==='string'&&saved.chainRoute?saved.chainRoute:'vision-chain';return filtered.filter(function(group){return group&&group.id!=='vision-http'&&group.id!==wrapper&&group.id!==chain&&group.id!=='deepseek-official-native'&&!String(group.id).endsWith('-vision');});})();
      var groups=baseGroups,groupById=new Map(groups.map(function(group){return [group.id,group];}));
      function hasDraft(key){return Object.prototype.hasOwnProperty.call(drafts,key);}
      function value(key,fallback){var out=hasDraft(key)?drafts[key]:saved[key];return out===undefined?fallback:out;}
      function toggleValue(key,fallback){return bool(value(key,fallback));}
      function setValue(key,next){setDrafts(function(previous){var copy=Object.assign({},previous);copy[key]=next;return copy;});setSaveState({status:'idle'});}
      function chainRows(){return chainDraft===undefined?chainUiRows(saved.providers):chainDraft;}
      function wrapperRows(){return wrapperDraft===undefined?expandWrappers(saved.wrappedProviders):wrapperDraft;}
      function guidanceRows(){var base=arr(saved.guidanceOverrides);return guidanceDraft===undefined?(base.length?base:[{kind:'',text:''}]):guidanceDraft;}
      function userHas(key){return hasOwn(user,key);}

      var numberMeta={timeoutMs:[1000,600000],visionTaskTimeoutMs:[1000,180000],ocrTimeoutMs:[1000,120000],downscaleMaxPixels:[1000,100000000],cacheTtlSeconds:[0,31536000],cacheMaxEntries:[1,100000],visionDepthMaxCalls:[0,100],visionTurnBudgetMs:[0,600000]};
      var boolKeys=new Set(['localOnlyVision','visionOnByDefault','freeFallback','tool','structuredVisionBootstrap','desktopScreenshot','downscale','cache','freeCloudFirst','autoWrapProviders','rewriteImages','routing','reverseRouting','progressiveTools','stealth']);
      function numberRun(key,raw){if(raw===''||raw===null||raw===undefined)return undefined;var n=Number(raw),meta=numberMeta[key];if(!meta||!Number.isFinite(n)||!Number.isInteger(n)||n<meta[0]||n>meta[1])return undefined;if(key==='visionTurnBudgetMs'&&n!==0&&n<10000)return undefined;return {value:n};}
      function draftRun(key,raw){
        if(boolKeys.has(key))return {value:bool(raw)};
        if(numberMeta[key])return numberRun(key,raw);
        if(key==='routingMode')return raw==='auto'||raw==='ordered'?{value:raw}:undefined;
        if(key==='visionDepth')return raw==='fast'||raw==='standard'||raw==='deep'?{value:raw}:undefined;if(key==='ocrEngine')return raw==='auto'||raw==='tesseract'||raw==='vision'?{value:raw}:undefined;
        if(key==='textProvider'){var pair=obj(raw),p=String(pair.provider||'').trim(),m=String(pair.model||'').trim();if(!p&&!m)return {clear:true};return p&&m?{value:{provider:p,model:m}}:undefined;}
        if(key==='localOllama'||key==='localLmStudio'){var defaults=key==='localOllama'?{baseURL:'http://127.0.0.1:11434/v1',model:'qwen2.5vl',maxTokens:4096,reasoningEffort:'none'}:{baseURL:'http://localhost:1234/v1',model:'',maxTokens:4096,reasoningEffort:'none'};var parsed=parseLocal(raw,defaults);if(key==='localLmStudio'&&parsed.enabled===true&&String(parsed.model||'').trim()==='')return undefined;return {value:parsed};}
        if(key==='proxyHosts'||key==='extraVisionModels'){var list=arr(raw).map(function(x){return String(x||'').trim();}).filter(Boolean);return list.length?{value:list}:{clear:true};}
        if(key==='proxy'||key==='wrapperRoute'||key==='chainRoute'){var text=String(raw||'').trim();return text?{value:text}:{clear:true};}
        return {value:raw};
      }
      var chainCanonical=canonicalChain(saved.providers,chainRows()),chainDirty=chainDraft!==undefined&&!same(chainCanonical,arr(saved.providers));
      var wrapperCanonical=collapseWrappers(wrapperRows()),wrapperDirty=wrapperDraft!==undefined&&!same(wrapperCanonical,arr(saved.wrappedProviders));
      var guidanceCanonical=canonicalGuidance(guidanceRows()),guidanceDirty=guidanceDraft!==undefined&&!same(guidanceCanonical,arr(saved.guidanceOverrides));
      var dirtyKeys=Object.keys(drafts).filter(function(key){var run=draftRun(key,drafts[key]);if(!run||run.clear)return true;return !readbackEqual(key,run.value,saved[key]);});
      var plan=[],invalidKeys=[];
      if(chainDirty)plan.push({key:'providers',run:{value:chainCanonical}});
      if(wrapperDirty)plan.push({key:'wrappedProviders',run:wrapperCanonical.length?{value:wrapperCanonical}:{clear:true}});
      if(guidanceDirty)plan.push({key:'guidanceOverrides',run:guidanceCanonical.length?{value:guidanceCanonical}:{clear:true}});
      dirtyKeys.forEach(function(key){var run=draftRun(key,drafts[key]);if(run===undefined)invalidKeys.push(key);else plan.push({key:key,run:run});});
      var dirty=chainDirty||wrapperDirty||guidanceDirty||dirtyKeys.length>0;
      var valid=validChain(chainRows())&&validWrapperRows(wrapperRows())&&validGuidance(guidanceRows())&&invalidKeys.length===0;

      async function applyPlan(items){return commitPlan(scope,items,drafts);}
      function clearLanded(landed){var set=new Set(landed);if(set.has('providers'))setChainDraft(undefined);if(set.has('wrappedProviders'))setWrapperDraft(undefined);if(set.has('guidanceOverrides'))setGuidanceDraft(undefined);setDrafts(function(previous){var next=Object.assign({},previous);set.forEach(function(key){delete next[key];});return next;});}
      function afterLanded(items,landed){var set=new Set(landed),added=[];if(set.has('desktopScreenshot')){var desktop=items.find(function(item){return item.key==='desktopScreenshot';});if(desktop&&desktop.run&&!desktop.run.clear&&bool(desktop.run.value))requestDesktopPermission();}if(set.has('extraVisionModels'))void loadCapabilities(true);
        if(set.has('routingMode')&&saved.routingMode!=='auto'&&items.some(function(item){return item.key==='routingMode'&&item.run&&item.run.value==='auto';})){try{window.dispatchEvent(new CustomEvent('vision-router:smart-selection-enabled'));}catch(_){}}
        if(set.has('providers')){
          var item=items.find(function(entry){return entry.key==='providers';});
          if(item&&item.run&&!item.run.clear){
            var previous=splitChain(saved.providers).users;
            added=splitChain(item.run.value).users.filter(function(row){return row.provider&&row.model&&!previous.some(function(old){return old.provider===row.provider&&old.model===row.model;});});
            
          }
        }
        ['localOllama','localLmStudio'].forEach(function(key){if(!set.has(key))return;var item=items.find(function(entry){return entry.key===key;});if(!item||!item.run||item.run.clear)return;var next=obj(item.run.value),old=obj(saved[key]),name=String(next.model||(key==='localOllama'?'qwen2.5vl':''));if(next.enabled!==true||!name||old.enabled===true&&same(old,next))return;added.push({provider:'vision-http',model:(key==='localOllama'?'local-ollama/':'local-lmstudio/')+name});});
        if(added.length)setModelOffers(function(old){return arr(old).filter(function(row){return !added.some(function(next){return row.provider===next.provider&&row.model===next.model;});}).concat(added);});
        return added.length>0;
      }
      function dismissModelOffer(row){setModelOffers(function(previous){return arr(previous).filter(function(item){return item.provider!==row.provider||item.model!==row.model;});});}
      function openModelOffer(row){try{window.dispatchEvent(new CustomEvent('vision-router:open-model-benchmark',{detail:{provider:row.provider,model:row.model}}));}catch(_){}}
      function modelOfferPanel(configured){var persisted=splitChain(saved.providers).users.concat(localModelRows());var offers=arr(modelOffers).filter(function(row){return persisted.some(function(current){return current.provider===row.provider&&current.model===row.model;})&&configured.some(function(current){return current.provider===row.provider&&current.model===row.model;});});if(!offers.length)return null;
        return h('div',{className:'vr-field','data-vr-model-benchmark-offer':'1'},h('strong',null,tx('已添加视觉模型 · 是否了解它擅长什么？','Vision model added · discover its strengths?')),h('p',{className:'vr-hint'},tx('测评是可选的，约6次请求；云端模型可能产生API用量。即使跳过也可以正常使用。','Optional, about 6 requests; cloud models may incur API usage. You can skip and use the model normally.')),offers.map(function(row){return h('div',{className:'vr-ia-field-head',key:row.provider+'/'+row.model},h('span',null,row.model),h('button',{type:'button',className:'vr-btn',onClick:function(){openModelOffer(row);}},tx('查看或开始测评','View or start test')),h('button',{type:'button',className:'vr-btn',onClick:function(){dismissModelOffer(row);}},tx('稍后','Later')));}));
      }
      async function save(){if(!scope||typeof scope.set!=='function'||!writable||saving||!dirty||!valid)return;setSaveState({status:'saving'});try{var outcome=await applyPlan(plan);clearLanded(outcome.landedFields||[]);afterLanded(plan,outcome.landedFields||[]);if(outcome.failed){reportFailures(outcome.failures);setSaveState({status:'error',error:tx('部分配置没有写入，未写入的修改已保留。','Some settings were not written; unwritten changes were kept.'),failures:outcome.failures});}else setSaveState({status:'saved'});}catch(error){var failure={field:'settings-plan',operation:'set',reason:'write-error',detail:error&&error.message?error.message:String(error)};reportFailures([failure]);setSaveState({status:'error',error:failure.detail,failures:[failure]});}}
      function discard(){setDrafts({});setChainDraft(undefined);setWrapperDraft(undefined);setGuidanceDraft(undefined);setSaveState({status:'idle'});}
      async function resetField(key){if(!scope||typeof scope.unset!=='function'||!writable||saving)return;setSaveState({status:'saving'});var item={key:key,run:{clear:true}};try{var outcome=await applyPlan([item]);if(outcome.landed){clearLanded([key]);afterLanded([item],[key]);setSaveState({status:'saved'});}else{reportFailures(outcome.failures);setSaveState({status:'error',error:tx('恢复默认没有写入，原设置仍保留。','Reset did not land; the existing setting was kept.'),failures:outcome.failures});}}catch(error){setSaveState({status:'error',error:error&&error.message?error.message:String(error)});}}

      function title(text,help){return h('div',{className:'vr-ia-section-head'},h('h3',{className:'vr-ia-title'},text),help?h('p',{className:'vr-hint'},help):null);}
      function card(children){return h('div',{className:'vr-card vr-card-open vr-ia-card'},h('div',{className:'vr-body',style:{borderTop:0}},children));}
      function override(key){return userHas(key)?h('span',{className:'vr-ia-badges'},h('span',{className:'vr-ia-badge'},tx('已覆盖','Overridden')),h('button',{type:'button',className:'vr-reset',disabled:!writable||saving,onClick:function(){void resetField(key);}},tx('恢复默认','Reset'))):null;}
      function fieldHead(key,label){return h('div',{className:'vr-ia-field-head'},h('span',{className:'vr-label'},label),override(key));}
      function toggle(key,label,hint,disabled){return h('div',{className:'vr-ia-toggle-row'},h('div',{className:'vr-ia-grow'},h('div',{className:'vr-ia-field-head'},h('span',{className:'vr-label'},label),override(key)),hint?h('p',{className:'vr-hint'},hint):null),h('input',{type:'checkbox',role:key==='localOnlyVision'?'switch':undefined,'aria-label':label,checked:toggleValue(key,key==='freeFallback'),disabled:disabled||!writable||saving,onChange:function(event){setValue(key,event.target.checked);}}));}
      function numberField(key,label,hint,min,max,disabled){var current=value(key,'');return h('div',{className:'vr-field'},fieldHead(key,label),h('input',{className:'vr-input',type:'number',min:min,max:max,value:current,disabled:disabled||!writable||saving,onChange:function(event){var text=event.target.value;setValue(key,text===''?'':Number(text));}}),hint?h('p',{className:'vr-hint'},hint):null,invalidKeys.includes(key)?h('p',{className:'vr-failed'},tx('输入值超出允许范围。','Value is outside the allowed range.')):null);}
      function textField(key,label,hint,disabled){return h('div',{className:'vr-field'},fieldHead(key,label),h('input',{className:'vr-input',value:String(value(key,'')||''),disabled:disabled||!writable||saving,onChange:function(event){setValue(key,event.target.value);}}),hint?h('p',{className:'vr-hint'},hint):null);}
      function textareaArray(key,label,hint,disabled){return h('div',{className:'vr-field'},fieldHead(key,label),h('textarea',{className:'vr-input vr-ia-textarea',value:arr(value(key,[])).join('\n'),disabled:disabled||!writable||saving,onChange:function(event){setValue(key,event.target.value.split(/\r?\n/).map(function(x){return x.trim();}).filter(Boolean));}}),hint?h('p',{className:'vr-hint'},hint):null);}
      function providerOptions(current){var nodes=[h('option',{value:'',key:'__empty'},tx('选择供应商…','Choose provider…'))];if(current&&!groupById.has(current))nodes.push(h('option',{value:current,key:'__stale-'+current},current+' '+tx('（已保存）','(saved)')));groups.forEach(function(group){nodes.push(h('option',{value:group.id,key:group.id},group.name&&group.name!==group.id?group.name+' ('+group.id+')':group.id));});return nodes;}
      function modelOptions(provider,current,allowAll){var group=groupById.get(provider),models=arr(group&&group.models),listed=new Set(models.map(function(model){return model&&model.id;}).filter(Boolean)),nodes=[h('option',{value:'',key:'__empty'},allowAll?tx('全部模型','All models'):(provider?tx('选择模型…','Choose model…'):tx('先选供应商','Choose provider first')))];if(current&&!listed.has(current))nodes.push(h('option',{value:current,key:'__stale-'+current},current+' '+tx('（已保存）','(saved)')));models.forEach(function(model){if(model&&typeof model.id==='string'&&model.id)nodes.push(h('option',{value:model.id,key:model.id},modelName(group,model.id)));});return nodes;}
      function modelRow(row,index,rows,setRows,allowAll){var ready=groups.length>0;function update(next){var copy=rows.map(function(item){return Object.assign({},item);});copy[index]=next;setRows(copy);setSaveState({status:'idle'});}function providerChanged(provider){var next=Object.assign({},row,{provider:provider,model:''});if(!allowAll)next.fallbacks=[];update(next);}function move(delta){var copy=rows.slice(),next=index+delta;if(next<0||next>=copy.length)return;var item=copy[index];copy[index]=copy[next];copy[next]=item;setRows(copy);setSaveState({status:'idle'});}function remove(){var copy=rows.filter(function(_,i){return i!==index;});setRows(copy.length?copy:[{provider:'',model:'',fallbacks:[]}]);setSaveState({status:'idle'});}return h('div',{className:'vr-chain-row',key:index,'data-vr-edit-row':allowAll?undefined:String(index)},ready?h('select',{className:'vr-input vr-select','aria-label':tx('供应商','Provider'),value:row.provider||'',disabled:!writable||saving,onChange:function(event){providerChanged(event.target.value);}},providerOptions(row.provider||'')):h('input',{className:'vr-input',placeholder:'provider','aria-label':tx('供应商','Provider'),'data-vr-model-selection':'provider',value:row.provider||'',disabled:!writable||saving,onChange:function(event){providerChanged(event.target.value);}}),ready?h('select',{className:'vr-input vr-select','aria-label':tx('模型','Model'),value:row.model||'',disabled:!writable||saving||!row.provider,onChange:function(event){update(Object.assign({},row,{model:event.target.value}));}},modelOptions(row.provider||'',row.model||'',allowAll)):h('input',{className:'vr-input',placeholder:allowAll?tx('model（留空=全部）','model (empty = all)'):'model','aria-label':tx('模型','Model'),'data-vr-model-selection':'model',value:row.model||'',disabled:!writable||saving,onChange:function(event){update(Object.assign({},row,{model:event.target.value}));}}),!allowAll&&rows.length>1?h('button',{type:'button',className:'vr-reset',disabled:!writable||saving||index===0,'aria-label':tx('上移模型','Move model up'),onClick:function(){move(-1);}},'↑'):null,!allowAll&&rows.length>1?h('button',{type:'button',className:'vr-reset',disabled:!writable||saving||index===rows.length-1,'aria-label':tx('下移模型','Move model down'),onClick:function(){move(1);}},'↓'):null,h('button',{type:'button',className:'vr-reset',disabled:!writable||saving,onClick:remove},tx('移除','Remove')));}

      function modelSearchBox(rows,home){
        if(!home||!home.pickerOpen)return null;
        var query=String(modelSearch||'').trim().toLowerCase(),tokens=query.split(/\s+/).filter(Boolean),matches=[];
        var target=Number.isInteger(home.pickerIndex)&&rows[home.pickerIndex]?home.pickerIndex:-1;
        groups.forEach(function(group){arr(group.models).forEach(function(model){var label=modelName(group,model.id),hay=(group.id+' '+(group.name||'')+' '+model.id+' '+label).toLowerCase();if(tokens.every(function(token){return hay.indexOf(token)>=0;}))matches.push({provider:group.id,model:model.id,label:label,group:group.name||group.id});});});
        function close(restoreFocus){setModelSearch('');setManualModel(undefined);home.closePicker(restoreFocus!==false);}
        function select(entry){
          if(!writable||saving||!entry.provider||!entry.model||rows.some(function(row,index){return index!==target&&row.provider===entry.provider&&row.model===entry.model;}))return;
          var next=rows.slice(),index=target;
          if(index<0)index=next.findIndex(function(row){return !row.provider&&!row.model;});
          if(index<0)index=next.length;
          next[index]={provider:entry.provider,model:entry.model,fallbacks:[]};
          setChainDraft(next);setSaveState({status:'idle'});close(true);
        }
        function manual(){if(!writable||saving)return;setManualModel(target>=0?{provider:rows[target].provider||'',model:rows[target].model||''}:{provider:'',model:''});}
        function move(delta){if(!writable||saving||target<0||target+delta<0||target+delta>=rows.length)return;var next=rows.slice(),item=next[target];next[target]=next[target+delta];next[target+delta]=item;setChainDraft(next);setSaveState({status:'idle'});close(true);}
        function remove(){if(!writable||saving||target<0)return;setChainDraft(rows.filter(function(_,index){return index!==target;}));setSaveState({status:'idle'});close(true);}
        function manualEditor(){if(!manualModel)return null;var provider=String(manualModel.provider||'').trim(),model=String(manualModel.model||'').trim(),duplicate=rows.some(function(row,index){return index!==target&&row.provider===provider&&row.model===model;});return h('div',{className:'vr-ia-picker-manual-fields','data-vr-manual-model-form':'1'},h('label',null,tx('供应商 ID','Provider ID'),h('input',{className:'vr-input',value:manualModel.provider,disabled:!writable||saving,onChange:function(event){setManualModel(Object.assign({},manualModel,{provider:event.target.value}));}})),h('label',null,tx('模型 ID','Model ID'),h('input',{className:'vr-input',value:manualModel.model,disabled:!writable||saving,onChange:function(event){setManualModel(Object.assign({},manualModel,{model:event.target.value}));}})),duplicate?h('p',{className:'vr-failed'},tx('该模型已添加。','Model already added.')):null,h('button',{type:'button',className:'vr-btn vr-btn-save',disabled:!writable||saving||!provider||!model||duplicate,onClick:function(){select({provider:provider,model:model});}},tx('确认模型','Confirm model')));}
        return h('dialog',{'data-vr-model-picker':'1',className:'vr-ia-model-picker','aria-labelledby':'vr-model-picker-title'},h('div',{className:'vr-ia-picker-head'},h('div',null,h('h3',{id:'vr-model-picker-title'},target>=0?tx('更换视觉模型','Replace vision model'):tx('添加视觉模型','Add vision model')),h('p',{className:'vr-hint'},tx('选择模型仅会加入待保存的修改；返回设置后点击「保存」才会生效。','Selecting a model stages a change. Return to Settings and select Save to apply it.'))),h('button',{type:'button',className:'vr-btn','aria-label':tx('关闭','Close'),onClick:function(){close(true);}},'×')),h('label',{className:'vr-label',htmlFor:'vr-model-search'},tx('搜索已配置的模型','Search configured models')),h('input',{id:'vr-model-search',className:'vr-input',type:'search','data-vr-model-search':'1',value:modelSearch,placeholder:tx('模型名或供应商…','Model name or provider…'),disabled:!writable||saving,onChange:function(event){setModelSearch(event.target.value);}}),h('div',{className:'vr-ia-model-search-results','aria-live':'polite'},matches.length?matches.slice(0,30).map(function(entry){var duplicate=rows.some(function(row,index){return index!==target&&row.provider===entry.provider&&row.model===entry.model;});return h('button',{type:'button',className:'vr-btn','data-vr-model-search-result':'1','data-vr-picker-provider':entry.provider,'data-vr-picker-model':entry.model,key:entry.provider+'/'+entry.model,disabled:!writable||saving||duplicate,onClick:function(){select(entry);}},h('span',{className:'vr-ia-grow'},h('strong',null,entry.label),h('span',{className:'vr-hint'},entry.group)),h('span',{className:'vr-hint'},duplicate?tx('已添加','Added'):tx('选择','Select')));}):h('p',{className:'vr-hint'},catalog.status==='loading'||catalog.status==='idle'?tx('正在读取 DSH 模型…','Loading DSH models…'):tx('没有匹配的模型。可尝试其他关键词，或手动配置。','No matching models. Try another search or configure manually.')),matches.length>30?h('p',{className:'vr-hint'},tx('显示前 30 项，请缩小搜索范围。','Showing 30 results; refine your search.')):null),manualEditor(),target>=0?h('div',{className:'vr-ia-picker-footer','data-vr-model-order-actions':'1'},h('button',{type:'button',className:'vr-btn',disabled:!writable||saving||target===0,onClick:function(){move(-1);}},tx('上移模型','Move model up')),h('button',{type:'button',className:'vr-btn',disabled:!writable||saving||target===rows.length-1,onClick:function(){move(1);}},tx('下移模型','Move model down')),h('button',{type:'button',className:'vr-btn',disabled:!writable||saving,onClick:remove},tx('移除模型','Remove model'))):null,h('div',{className:'vr-ia-picker-footer'},h('button',{type:'button',className:'vr-btn','data-vr-picker-manual':'1',disabled:!writable||saving,onClick:manual},tx('手动配置','Configure manually')),h('button',{type:'button',className:'vr-btn','data-vr-picker-cancel':'1',onClick:function(){close(true);}},tx('取消','Cancel'))));
      }
      function egressInstructions(){
        return tx(
          '数据流向：云端识图（含免费兜底）会上传图片、裁剪和提示词。免费或免 Key 不等于离线。要停止上传，请在本页开启「仅本地视觉」，然后点击「保存」。此开关仅限制 Vision Router 的视觉请求，不限制 Host 原生多模态模型的图片输入。云端聊天模型仍可能收到识图结果文字；要完全不出网，还需在聊天页选择本地聊天模型。',
          'Data flow: Cloud vision, including the free fallback, uploads images, crops and prompts. Free or keyless is not offline. To stop uploads from Vision Router, enable Local-only vision here and select Save. This does not control native Host multimodal image input. A cloud chat model may still receive result text; choose a local chat model in the composer to keep the whole workflow local.');
      }
      function egressNotice(localOnly,local,home,pending){
        if(home)return h('div',{className:'vr-ia-egress-flow','data-vr-egress-notice':'visible','data-vr-egress-policy':localOnly?'local-only':'cloud-allowed',key:'egress'},
          h('div',{className:'vr-ia-flow-row'},
            h('span',{className:'vr-ia-flow-node vr-ia-flow-image'},tx('图片与提示词','Images & prompts')),
            h('span',{className:'vr-ia-flow-arrow','aria-hidden':'true'},'→'),
            h('span',{className:'vr-ia-flow-node '+(localOnly?'vr-ia-flow-local':'vr-ia-flow-cloud')},localOnly?tx('仅允许本地视觉','Local vision only'):tx('允许云端视觉','Cloud vision allowed'))),
          h('p',{className:'vr-hint'},localOnly?tx('仅限制 DVR 视觉请求；原生图片输入和结果文字仍可能出网。','Applies to DVR vision only. Native image input and result text may still leave the device.'):tx('使用云端视觉时会上传图片、裁剪和提示词；当前允许云端，不代表正在上传。','Cloud vision uploads images, crops and prompts when used; this policy allows cloud requests, not necessarily an active upload.')),
          pending?h('p',{className:'vr-hint','data-vr-egress-pending':'1',role:'status'},localOnly?tx('关闭仅本地视觉尚未保存；当前仍仅允许本地 DVR 视觉请求。','Turning off Local-only vision is unsaved; DVR vision remains local-only.'):tx('仅本地视觉尚未生效；保存前仍允许 DVR 云端视觉请求。','Local-only vision is not active yet; DVR cloud vision is still allowed until saved.')):null,
          h('details',{className:'vr-ia-flow-details'},h('summary',null,tx('了解数据流向','Data flow details')),h('p',{className:'vr-hint'},localOnly?tx('Vision Router 路由的图片只发给本机视觉模型；识图结果仍交给当前聊天模型，若它在云端，结果文字可能出网。Host 原生多模态模型的图片输入不由此开关控制。要完全本地，请在聊天页选本地聊天模型。','Images routed by Vision Router stay with local vision models. Results may still go to a cloud chat model. This switch does not control native Host multimodal image input; choose a local chat model to keep the workflow local.'):egressInstructions(local))));
        if(localOnly)return h('p',{className:'vr-hint',key:'egress'},tx(
          'Vision Router 路由的图片只发给本机视觉模型；识图结果仍交给当前聊天模型，若它在云端，结果文字可能出网。Host 原生多模态模型的图片输入不由此开关控制。要完全本地，请在聊天页选本地聊天模型。',
          'Images routed by Vision Router stay with local vision models. Results may still go to a cloud chat model. This switch does not control native Host multimodal image input; choose a local chat model to keep the workflow local.'));
        var expanded=egressDismissed!==true;
        return h('div',{className:'vr-field',key:'egress','data-vr-egress-notice':expanded?'visible':'dismissed'},
          h('p',{className:expanded?'vr-failed':'vr-hint'},expanded?egressInstructions(local):
            tx('内置免费兜底及其他云端视觉服务会上传图片、裁剪内容和相关提示词；免费不等于离线。','The free fallback and other cloud vision services upload images, crops and relevant prompts; free does not mean offline.')),
          h('button',{type:'button',className:'vr-btn',onClick:function(){saveNoticeDisplay(expanded);}},
            expanded?tx('收起详细说明','Collapse details'):tx('查看数据流向与如何关闭出网','View data flow and how to stop uploads')));
      }
      function homeAddMenu(home){return h('details',{className:'vr-ia-add-model'},h('summary',{'data-vr-home-add-model':'1'},h('svg',{className:'vr-ia-add-icon',viewBox:'0 0 16 16',width:14,height:14,fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round','aria-hidden':'true'},h('path',{d:'M8 3v10M3 8h10'})),h('span',{className:'vr-ia-add-label'},tx('添加视觉模型','Add vision model'))),h('div',{className:'vr-ia-actions'},h('button',{type:'button',className:'vr-btn','data-vr-home-add-dsh':'1',disabled:!writable||saving,onClick:function(event){var menu=event&&event.currentTarget&&event.currentTarget.closest('details');if(menu){menu.open=false;var trigger=menu.querySelector('summary');if(trigger)trigger.focus({preventScroll:true});}home.pick();}},tx('DSH 已配置模型','DSH models')),h('button',{type:'button',className:'vr-btn','data-vr-home-local-model':'1',disabled:!writable||saving,onClick:function(event){var menu=event&&event.currentTarget&&event.currentTarget.closest('details');if(menu){menu.open=false;var trigger=menu.querySelector('summary');if(trigger)trigger.focus({preventScroll:true});}home.local();}},tx('本地模型 · Ollama / LM Studio','Local · Ollama / LM Studio'))));}
      function generalPage(overviewOnly,home){
        var rows=chainRows(),configured=rows.filter(function(row){return row&&row.provider&&row.model;}),localModels=localModelRows(),savedModels=splitChain(saved.providers).users.filter(function(row){return row.provider&&row.model;});
        var localOnly=toggleValue('localOnlyVision',false),activeLocalOnly=bool(saved.localOnlyVision),localOnlyPending=localOnly!==activeLocalOnly,fallback=!activeLocalOnly&&(saved.freeFallback===undefined||bool(saved.freeFallback));
        var readiness=configured.map(function(row){
          var providerCaps=obj(caps.capabilities)[row.provider],cap=obj(providerCaps)[row.model];
          return {row:row,state:visionInputReadiness(cap,caps.status)};
        });
        var needsHostFix=readiness.some(function(entry){return entry.state==='text-only';});
        var hasBlocked=readiness.some(function(entry){return entry.state==='blocked';});
        var allEvidence=readiness.length>0&&readiness.every(function(entry){return entry.state==='evidence';});
        var status=localOnlyPending?(localOnly?tx('仅本地视觉待保存','Local-only vision pending Save'):tx('关闭仅本地视觉待保存','Turning off local-only pending Save')):
          activeLocalOnly?tx('仅本地视觉策略已启用','Local-only vision policy enabled'):
          needsHostFix?tx('有模型可能看不了图片','Some models may not receive images'):
          hasBlocked?tx('有模型暂时不可用','Some models are unavailable'):
          allEvidence?tx('已添加识图模型','Vision models added'):
          savedModels.length||localModels.length?tx('已添加识图模型','Vision models added'):
          fallback?tx('免费服务已启用 · 未验证连接','Free service enabled · Connection unverified'):
          tx('暂无可用识图模型','No vision model configured');
        var ordered=configured.map(function(row){return row.model;});
        if(fallback)ordered.push(tx('内置免费兜底','Built-in free fallback'));
        var stale=catalog.status==='ready'?configured.filter(function(row){
          var group=groupById.get(row.provider);
          return !group||!arr(group.models).some(function(model){return model&&model.id===row.model;});
        }):[];
        function readinessHint(entry){
          if(entry.state==='text-only')return tx(
            'DSH 尚未为这个模型开启图片输入，可能无法识图。请到「设置 → 模型」开启「图片」，然后点下方「重新检测」。',
            'Image input is not enabled for this model in DSH, so vision may fail. Enable Image in Settings → Models, then choose Recheck below.');
          if(entry.state==='blocked')return tx('这个模型暂时不可用，请换一个。','This model is unavailable. Choose another one.');
          return tx('还不能确认这个模型是否能识图。可以先发一张图片试试。','Image support is unverified. Try sending an image.');
        }
        function advancedReadinessHelp(entry){
          if(entry.state!=='text-only')return null;
          return h('details',{className:'vr-field',key:'readiness-help-'+entry.row.provider+'/'+entry.row.model},
            h('summary',null,tx('旧版 DSH 怎么设置？','Using an older DSH version?')),
            h('p',{className:'vr-hint'},tx(
              '旧版 DSH：llm-pi-ai 使用 input: [text, image]；llm-deepseek 使用 inputModalities: [text, image]。只有模型本身支持图片时才这样配置。经验证的 HTTP Chat Completions 通道也可能直接桥接；单独添加视觉能力标记不能开启图片传输。',
              'Older DSH: llm-pi-ai uses input: [text, image]; llm-deepseek uses inputModalities: [text, image]. Only declare image input if the model supports it. Verified HTTP Chat Completions may bridge; a capability label alone cannot enable image delivery.')));
        }
        return h(React.Fragment,null,title(tx('常规','General'),tx('这里只设置“谁负责看图”。聊天模型仍在聊天页选择。','This page only decides who reads images; the chat model is still chosen in chat.')),card([h('div',{className:'vr-ia-status',key:'status','data-vr-model-status':home?'1':undefined},home&&!localOnlyPending&&!activeLocalOnly&&!needsHostFix&&!hasBlocked&&(savedModels.length||localModels.length||fallback)?null:h('strong',null,(home?'':activeLocalOnly?'🔒 ':localOnlyPending?'⚠ ':savedModels.length||localModels.length||fallback?'● ':'⚠ ')+status),home?null:h('p',{className:'vr-hint'},tx('需要看图时，在聊天框旁点击「👁 识图」。','Use “👁 Vision” beside the chat box when an image needs inspection.')),!home&&localOnlyPending?h('p',{className:localOnly?'vr-failed':'vr-hint',key:'local-only-pending'},localOnly?tx('尚未生效：请点击页面底部「保存」。保存前图片仍可能上传。','Not active yet: select Save at the bottom. Images may still be uploaded until saved.'):tx('还没有保存：当前仍在仅本地视觉模式，保存后才会允许云端识图。','Not saved yet: Local-only vision remains active until you save.')):null,!home&&ordered.length?h('p',{className:'vr-ia-chain-summary'},ordered.join(' → ')):null,stale.length?h('p',{className:'vr-failed'},tx('有已保存的识图模型当前不在可调用目录中；请到“诊断”重新检测。','A saved vision model is not currently in the callable catalog; re-detect it in Diagnostics.')):null),overviewOnly!==undefined?h('div',{className:'vr-ia-toggle-row','data-vr-home-routing':'1'},h('div',{className:'vr-ia-grow'},fieldHead('routingMode',tx('智能选择模型','Smart model selection')),h('p',{className:'vr-hint'},tx('优先实测能力；未测按配置顺序。不自动测评。','Measured strengths first; otherwise configured order. No auto tests.'))),h('input',{type:'checkbox',role:'switch','aria-label':tx('智能选择模型','Smart model selection'),checked:value('routingMode','auto')==='auto',disabled:!writable||saving,onChange:function(event){setValue('routingMode',event.target.checked?'auto':'ordered');}})):null,home?h('div',{'data-vr-home-model-list':'1','data-vr-model-table':'1'},h('div',{className:'vr-ia-table-head','aria-hidden':'true'},h('span',null,tx('模型','Model')),h('span',null,tx('来源','Source')),h('span',null,tx('能力','Capability')),h('span',null,tx('操作','Actions'))),rows.map(function(row,index){if(!row.provider&&!row.model)return null;var persisted=savedModels.some(function(entry){return entry.provider===row.provider&&entry.model===row.model;});return h('div',{className:'vr-ia-model-summary','data-vr-home-benchmark':'1','data-vr-model-source':'dsh','data-vr-pending-model':persisted?undefined:'1',key:row.provider+'/'+row.model+'/'+index},h('div',{className:'vr-ia-grow'},h('input',{type:'hidden','data-vr-model-selection':'provider',value:row.provider}),h('input',{type:'hidden','data-vr-model-selection':'model',value:row.model}),h('strong',{title:row.model},row.model||tx('未选择模型','No model selected')),persisted?null:h('span',{className:'vr-hint'},tx('待保存','Pending Save'))),h('span',{className:'vr-ia-model-origin',title:row.provider},row.provider),h('span',{className:'vr-ia-capability-placeholder'},tx('尚未测评','Not benchmarked')),h('button',{type:'button',className:'vr-btn vr-ia-model-edit',disabled:!writable||saving,onClick:function(){home.pick(index);}},tx('编辑','Edit')),h('button',{type:'button',className:'vr-btn vr-ia-model-test',disabled:!row.provider||!row.model,onClick:function(){openModelOffer(row);}},tx('测评','Test')));}),localModels.map(function(row){return h('div',{className:'vr-ia-model-summary','data-vr-home-benchmark':'1','data-vr-model-source':'local',key:row.key},h('div',{className:'vr-ia-grow'},h('input',{type:'hidden','data-vr-model-selection':'provider',value:row.provider}),h('input',{type:'hidden','data-vr-model-selection':'model',value:row.model}),h('strong',{title:row.display},row.display)),h('span',{className:'vr-ia-model-origin',title:row.label+' · '+tx('本地','Local')},row.label+' · '+tx('本地','Local')),h('span',{className:'vr-ia-capability-placeholder'},tx('尚未测评','Not benchmarked')),h('button',{type:'button',className:'vr-btn vr-ia-model-edit',onClick:function(){home.local(row.key);}},tx('编辑','Edit')),h('button',{type:'button',className:'vr-btn vr-ia-model-test',onClick:function(){openModelOffer(row);}},tx('测评','Test')));}),h('div',{className:'vr-ia-model-summary','data-vr-free-model':'1','data-vr-model-source':'free'},h('div',{className:'vr-ia-grow'},h('strong',null,tx('内置免费视觉服务','Built-in free vision'))),h('span',{className:'vr-ia-model-origin',title:tx('OVHcloud · 云端','OVHcloud · Cloud')},tx('OVHcloud · 云端','OVHcloud · Cloud')),h('span',{className:'vr-ia-free-status',title:activeLocalOnly?tx('仅本地视觉已生效；免费服务已暂停，原设置保留。','Local-only vision is active; free vision is paused and its preference retained.'):fallback?tx('免费服务已启用，连接尚未验证。','Free vision is enabled; connection has not been verified.'):tx('免费服务已关闭。','Free vision is disabled.')},activeLocalOnly?tx('已暂停','Paused'):fallback?tx('未验证','Unverified'):tx('已关闭','Disabled')),h('div',{className:'vr-ia-free-actions'},override('freeFallback'),h('input',{type:'checkbox',role:'switch','aria-label':tx('内置免费视觉服务','Built-in free vision'),checked:toggleValue('freeFallback',true),disabled:localOnly||!writable||saving,onChange:function(event){setValue('freeFallback',event.target.checked);}})))):null,home?null:toggle('freeFallback',tx('内置免费兜底','Built-in free fallback'),activeLocalOnly?tx('仅本地视觉开启时，OVH 免费兜底由运行时强制禁用；这里保留原设置，关闭仅本地视觉后可恢复。','The OVH fallback is runtime-blocked while Local-only vision is enabled. Its saved value is preserved and becomes active again when Local-only vision is turned off.'):tx('这是远程 OVHcloud 服务；前面的模型都失败后会上传图片并自动尝试，无需 API Key。','This is a remote OVHcloud service. After earlier models fail, it uploads the image and tries automatically; no API key is required.'),localOnly),home?null:egressNotice(activeLocalOnly,local,home),home?h('section',{'data-vr-home-privacy':'1',className:'vr-ia-privacy'},h('h3',{className:'vr-ia-privacy-heading'},tx('隐私与数据流向','Privacy & data flow')),h('div',{className:'vr-ia-privacy-grid'},egressNotice(activeLocalOnly,local,home,localOnlyPending),toggle('localOnlyVision',tx('仅本地视觉','Local-only vision'),tx('仅限制 DVR 视觉请求。','DVR vision requests only.'),false))):toggle('localOnlyVision',tx('仅本地视觉','Local-only vision'),tx('只使用本机识图模型；云端识图和免费兜底暂停，原配置保留。识图结果文字仍可能发给云端聊天模型。远程修改也会改变 Host 的图像数据流向。','Use only local vision models; cloud vision and the free fallback are paused without deleting settings. Result text may still go to a cloud chat model. Remote changes also affect the Host image-data flow.'),false),toggle('visionOnByDefault',tx('新建原生视觉会话默认开启识图','Vision on by default for new native-image sessions'),tx('仅在新建顶层会话且初始聊天模型已验证支持原生图片时生效。不改变已有会话、文本模型路由或子智能体继承策略。','Applies only at creation of a top-level session with a verified native-image model. Existing sessions, text-only routes and subagent inheritance remain unchanged.'),false),home?modelOfferPanel(configured.concat(localModels)):null,modelSearchBox(rows,home),home&&home.localOpen?h('div',{'data-vr-local-model-editor':'1'},h('p',{className:'vr-hint'},tx('连接 Ollama 或 LM Studio；启用本地模型不影响其他视觉模型。','Connect Ollama or LM Studio; local models can coexist with other vision models.')),localModelCards(home.localKey),h('button',{type:'button',className:'vr-btn',onClick:home.closeLocal},tx('收起本地连接设置','Hide local connection settings'))):null] ),overviewOnly?null:card([h('div',{className:'vr-field',id:'vr-vision-backend-chain','data-vr-guide-target':'vision-backend',key:'chain'},fieldHead('providers',tx('DSH 模型与基础顺序','DSH models & baseline order')),h('p',{className:'vr-hint'},tx('这是 DSH 模型的基础顺序。智能选择关闭或缺少可靠能力数据时按此顺序尝试；失败时自动切换。','This is the baseline DSH model order. It is used when smart selection is off or reliable evidence is missing; failures fall through automatically.')),home?null:rows.map(function(row,index){return modelRow(row,index,rows,setChainDraft,false);}),home?null:modelOfferPanel(configured),
        readiness.filter(function(entry){return !localOnly&&(caps.status==='ready'||caps.status==='error')&&entry.state!=='evidence';}).map(function(entry,index){return h('div',{
          className:'vr-field',key:'readiness-'+index,'data-vr-model-readiness':entry.state
        },h('p',{className:entry.state==='text-only'||entry.state==='blocked'?'vr-failed':'vr-hint'},
          entry.row.model+'：'+readinessHint(entry)),advancedReadinessHelp(entry));}),
        !localOnly&&(caps.status==='ready'||caps.status==='error')&&readiness.some(function(entry){return entry.state==='text-only'||entry.state==='unknown';})?
          h('button',{type:'button',className:'vr-btn',onClick:invalidateCatalog},tx('重新检测','Recheck')):null,
        home?null:h('button',{type:'button',className:'vr-btn',disabled:!writable||saving,onClick:function(){setChainDraft(rows.concat([{provider:'',model:'',fallbacks:[]}]))}},tx('+ 添加视觉模型','+ Add vision model')))]));}
      function strategyPage(){
        var structured=toggleValue('structuredVisionBootstrap',false);
        var rawDepth=String(value('visionDepth','standard')||'standard');
        var depth=rawDepth==='fast'||rawDepth==='deep'?rawDepth:'standard';
        var rows=guidanceRows();
        var rawCap=Number(value('visionDepthMaxCalls',0));
        var capEnabled=Number.isInteger(rawCap)&&rawCap>=1&&rawCap<=100;
        var capValue=capEnabled?rawCap:4;
        function setCapEnabled(enabled){setValue('visionDepthMaxCalls',enabled?capValue:0);}
        function setCapValue(event){var text=event.target.value;setValue('visionDepthMaxCalls',text===''?'':Number(text));}
        return h(React.Fragment,null,
          title(tx('识图策略','Vision strategy'),tx('只有想改变识图方式或质量时才需要来这里。','Change these only when you want different vision behavior or quality.')),
          card([
            h('div',{className:'vr-ia-mode-options',role:'radiogroup','aria-label':tx('识图方式','Vision mode')},
              [false,true].map(function(choice){
                var info=choice?tx('先整体观察，再按问题调用 OCR、裁剪和定位。适合复杂图片；至少增加一次视觉调用。','Scan once, then use OCR, cropping or localization to investigate. Better for complex images; adds at least one vision call.'):tx('聊天模型按需调用视觉工具，不强制首遍扫描。','The chat model calls vision tools only when needed; no forced first scan.');
                return h('div',{className:'vr-ia-mode-option'+(structured===choice?' vr-ia-mode-selected':''),key:String(choice)},h('label',{className:'vr-ia-mode-select'},
                  h('input',{type:'radio',name:'vr-vision-mode',checked:structured===choice,disabled:!writable||saving,'data-vr-vision-mode-choice':choice?'structured':'on-demand',onChange:function(){setValue('structuredVisionBootstrap',choice);}}),
                  h('span',{className:'vr-ia-mode-copy'},h('strong',null,choice?tx('深度识图（1+x）','Deep vision (1+x)'):tx('按需识图','On-demand vision')),
                    h('span',{className:'vr-hint'},choice?tx('先看整体，再深入查证。','Scan first, then inspect details.'):tx('按需调用，减少额外请求。','Inspect only when needed.'))
                  )),h('div',{className:'vr-ia-mode-help','data-vr-mode-help':choice?'structured':'on-demand'},h('button',{type:'button','aria-describedby':choice?'vr-mode-tip-deep':'vr-mode-tip-demand','aria-label':choice?tx('了解深度识图','About deep vision'):tx('了解按需识图','About on-demand vision')},'ⓘ'),h('div',{className:'vr-ia-mode-tooltip',id:choice?'vr-mode-tip-deep':'vr-mode-tip-demand',role:'tooltip'},info)));
              }))
          ]),
          h('details',{className:'vr-ia-subcard','data-vr-strategy-expert':'1'},
            h('summary',{className:'vr-label'},tx('高级识图设置','Advanced vision settings')),
            userHas('structuredVisionBootstrap')?h('div',{className:'vr-ia-mode-header'},override('structuredVisionBootstrap')):null,
          structured?card([
            h('div',{className:'vr-field',key:'depth'},
              fieldHead('visionDepth',tx('看图深度','Vision depth')),
              h('select',{
                className:'vr-input vr-select',
                'data-vr-depth-strategy':'1',
                value:depth,
                disabled:!writable||saving,
                onChange:function(event){setValue('visionDepth',event.target.value);}
              },
                h('option',{value:'fast'},tx('快速（优先整体判断）','Quick (overall-first)')),
                h('option',{value:'standard'},tx('标准（按需查证，默认）','Standard (evidence as needed, default)')),
                h('option',{value:'deep'},tx('细致（主动交叉验证）','Thorough (proactive cross-checking)'))
              ),
              h('p',{className:'vr-hint'},tx('看图深度只决定识图策略，不限制调用次数。','Vision depth chooses the inspection strategy; it does not limit call count.'))
            ),
          ]):null,
            card([toggle('tool',tx('Agent 按需使用识图工具','Let the agent use vision tools on demand'),tx('允许聊天模型根据任务继续细看、OCR、定位、裁剪和比较图片。建议开启。','Lets the chat model inspect, OCR, locate, crop, and compare images as needed. Recommended on.')),]),
            structured?card([h('div',{className:'vr-field',key:'guidance'},
              fieldHead('guidanceOverrides',tx('自定义识图引导','Custom vision guidance')),
              h('p',{className:'vr-hint'},tx('通常无需设置。','Usually unnecessary.')),
              rows.map(function(row,index){return h('div',{className:'vr-chain-row',key:index},
                h('input',{className:'vr-input',placeholder:'document',value:row.kind||'',disabled:!writable||saving,onChange:function(event){var copy=rows.map(function(item){return Object.assign({},item);});copy[index]={kind:event.target.value,text:row.text||''};setGuidanceDraft(copy);}}),
                h('input',{className:'vr-input',placeholder:tx('重点关注合同条款和签名','Focus on clauses and signatures'),value:row.text||'',disabled:!writable||saving,onChange:function(event){var copy=rows.map(function(item){return Object.assign({},item);});copy[index]={kind:row.kind||'',text:event.target.value};setGuidanceDraft(copy);}}),
                h('button',{type:'button',className:'vr-reset',disabled:!writable||saving,onClick:function(){var copy=rows.filter(function(_,i){return i!==index;});setGuidanceDraft(copy.length?copy:[{kind:'',text:''}]);}},tx('移除','Remove'))
              );}),
              h('button',{type:'button',className:'vr-btn',disabled:!writable||saving,onClick:function(){setGuidanceDraft(rows.concat([{kind:'',text:''}]))}},tx('+ 添加自定义引导','+ Add custom guidance'))
            )]):null,
            card([
            h('div',{className:'vr-field',key:'depth-cap','data-vr-depth-cap':'1'},
              h('div',{className:'vr-ia-toggle-row'},
                h('div',{className:'vr-ia-grow'},
                  fieldHead('visionDepthMaxCalls',tx('限制深挖次数','Limit deep-dive calls')),
                  h('p',{className:'vr-hint'},tx('默认关闭，不限制视觉证据调用次数。启用后只统计成功且产生有效证据的深挖调用；bootstrap、失败或空证据调用不占次数。','Off by default, so visual evidence calls are unlimited. When enabled, only successful deep-dive calls that produce usable evidence count; bootstrap, failed, and empty-evidence calls do not.'))
                ),
                h('input',{
                  type:'checkbox',
                  'data-vr-depth-cap-toggle':'1',
                  checked:capEnabled,
                  disabled:!writable||saving,
                  onChange:function(event){setCapEnabled(event.target.checked);}
                })
              ),
              capEnabled?h('div',{className:'vr-field'},
                h('span',{className:'vr-label'},tx('最多深挖次数','Maximum deep-dive calls')),
                h('input',{
                  className:'vr-input',type:'number',min:1,max:100,step:1,
                  'data-vr-depth-cap-value':'1',
                  value:rawCap,
                  disabled:!writable||saving,
                  onChange:setCapValue
                }),
                invalidKeys.includes('visionDepthMaxCalls')?h('p',{className:'vr-failed'},tx('请输入 1–100 之间的整数。','Enter an integer from 1 to 100.')):null
              ):null
            )
          ]))
        );
      }
      function localProviderCard(key,label,defaults,which){var current=Object.assign({},defaults,obj(value(key,{}))),opened=which==='ollama'?open.ollama:open.lmstudio;function update(patch){setValue(key,Object.assign({},current,patch));}function sample(name,min,max){return h('div',{className:'vr-field'},h('span',{className:'vr-label'},name),h('input',{className:'vr-input',type:'number',step:'0.1',min:min,max:max,value:current[name]===undefined?'':current[name],disabled:!writable||saving,onChange:function(event){var patch={};patch[name]=event.target.value===''?undefined:Number(event.target.value);update(patch);}}));}return card([h('div',{className:'vr-ia-backend-head',key:'head'},h('div',null,h('div',{className:'vr-ia-field-head'},h('strong',null,label),override(key)),h('p',{className:'vr-hint'},current.enabled?tx('已启用','Enabled'):tx('未启用','Disabled'))),h('input',{type:'checkbox',role:'switch','aria-label':label,checked:current.enabled===true,disabled:!writable||saving,onChange:function(event){update({enabled:event.target.checked});}})),h('div',{className:'vr-field',key:'model'},h('span',{className:'vr-label'},tx('模型','Model')),h('input',{className:'vr-input',value:String(current.model||''),disabled:!writable||saving,onChange:function(event){update({model:event.target.value});}}),key==='localLmStudio'&&invalidKeys.includes(key)?h('p',{className:'vr-failed'},tx('启用 LM Studio 时必须填写真实模型标识。','A real model id is required when LM Studio is enabled.')):null),h('div',{className:'vr-field',key:'url'},h('span',{className:'vr-label'},tx('服务地址','Service URL')),h('input',{className:'vr-input',value:String(current.baseURL||''),disabled:!writable||saving,onChange:function(event){update({baseURL:event.target.value});}})),h('button',{type:'button',className:'vr-btn',onClick:function(){setOpen(Object.assign({},open,which==='ollama'?{ollama:!opened}:{lmstudio:!opened}));}},opened?tx('收起高级连接设置','Hide advanced connection settings'):tx('高级连接设置','Advanced connection settings')),opened?h('div',{className:'vr-ia-subgrid',key:'advanced'},h('div',{className:'vr-field'},h('span',{className:'vr-label'},tx('请求协议','Request protocol')),h('select',{className:'vr-input',value:current.format==='anthropic'?'anthropic':current.format==='lmstudio'?'lmstudio':'openai',disabled:!writable||saving,onChange:function(event){update({format:event.target.value});}},h('option',{value:'openai'},'OpenAI'),h('option',{value:'anthropic'},'Anthropic'),which==='lmstudio'?h('option',{value:'lmstudio'},tx('LM Studio 原生','LM Studio native')):null)),h('div',{className:'vr-field'},h('span',{className:'vr-label'},tx('最大输出 token','Max output tokens')),h('input',{className:'vr-input',type:'number',step:'256',min:'256',max:'32768',value:String(current.maxTokens||4096),disabled:!writable||saving,onChange:function(event){update({maxTokens:Number(event.target.value)});}})),h('div',{className:'vr-field'},h('span',{className:'vr-label'},tx('推理强度','Reasoning effort')),h('select',{className:'vr-input',value:String(current.reasoningEffort||defaults.reasoningEffort||'provider_default'),disabled:!writable||saving||(which==='lmstudio'?current.format!=='lmstudio':current.format==='anthropic'),onChange:function(event){update({reasoningEffort:event.target.value});}},h('option',{value:'provider_default'},tx('服务端默认','Provider default')),h('option',{value:'none'},tx('关闭推理','Disable reasoning')),h('option',{value:'low'},'low'),h('option',{value:'medium'},'medium'),h('option',{value:'high'},'high'),h('option',{value:'max'},'max'))),sample('temperature',0,2),sample('top_p',0,1)):null]);}
      function localModelCards(only){return [only&&only!=='localOllama'?null:localProviderCard('localOllama','Ollama',{enabled:false,baseURL:'http://127.0.0.1:11434/v1',model:'qwen2.5vl',format:'openai',maxTokens:4096,reasoningEffort:'none'},'ollama'),only&&only!=='localLmStudio'?null:localProviderCard('localLmStudio','LM Studio',{enabled:false,baseURL:'http://localhost:1234/v1',model:'',format:'openai',maxTokens:4096,reasoningEffort:'none'},'lmstudio')];}
      function localModelRows(){return [['localOllama','Ollama','local-ollama','qwen2.5vl'],['localLmStudio','LM Studio','local-lmstudio','']].map(function(entry){var current=obj(saved[entry[0]]),name=String(current.model||entry[3]);return {key:entry[0],label:entry[1],provider:'vision-http',model:entry[2]+'/'+name,display:name,enabled:current.enabled===true&&!!name};}).filter(function(row){return row.enabled;});}
      function localPageContent(includeModels){return h(React.Fragment,null,title(tx('本地与设备','Local & device'),tx('本地视觉可让图像像素留在本机；但若云端识图行或免费兜底仍开启，失败时仍可能出网，识图结果也会交给当前聊天模型。','Local vision can keep image pixels on this machine. Cloud vision rows or the free fallback may still send them off-device after a failure, and vision result text is still passed to the current chat model.')),includeModels===false?null:localModelCards(),optionalOcrPanel(),card([h('div',{className:'vr-field vr-ia-ocr-default',key:'ocr-engine'},fieldHead('ocrEngine',tx('OCR 默认引擎','Default OCR engine')),h('select',{className:'vr-input',value:String(value('ocrEngine','auto')||'auto'),disabled:!writable||saving,onChange:function(event){setValue('ocrEngine',event.target.value);}},h('option',{value:'auto'},tx('自动','Auto')),h('option',{value:'tesseract'},tx('仅 Tesseract','Tesseract only')),h('option',{value:'vision'},tx('仅视觉模型','Vision model only'))),h('p',{className:'vr-hint'},tx('自动：优先 PP-OCRv6，其次 Tesseract，最后视觉模型。单次调用显式指定的引擎始终优先。','Auto: PP-OCRv6, then Tesseract, then vision. An explicitly selected per-call engine always takes priority.')))]),card([toggle('desktopScreenshot',tx('允许 Agent 读取桌面截图','Allow the agent to capture the desktop'),tx('这是独立的隐私权限；macOS 上保存为开启后会立即触发屏幕录制权限检查。','This is a separate privacy permission; on macOS saving it enabled immediately triggers the screen-recording permission check.'))]));}
      function wrappersEditor(){var rows=wrapperRows();return h('div',{className:'vr-field'},fieldHead('wrappedProviders',tx('哪些聊天模型可以开启识图','Which chat models can use Vision mode')),h('p',{className:'vr-hint'},tx('通常无需修改；模型留空表示整个 Provider。','Usually leave this alone; an empty model means the whole provider.')),rows.map(function(row,index){return modelRow(row,index,rows,setWrapperDraft,true);}),h('button',{type:'button',className:'vr-btn',disabled:!writable||saving,onClick:function(){setWrapperDraft(rows.concat([{provider:'',model:''}]))}},tx('+ 添加范围','+ Add scope')));}
      function textProviderEditor(){var current=Object.assign({provider:'',model:''},obj(value('textProvider',{}))),ready=groups.length>0;return h('div',{className:'vr-field'},fieldHead('textProvider',tx('文字回退模型','Text fallback model')),h('div',{className:'vr-chain-row'},ready?h('select',{className:'vr-input',value:current.provider||'',disabled:!writable||saving,onChange:function(event){setValue('textProvider',{provider:event.target.value,model:''});}},providerOptions(current.provider||'')):h('input',{className:'vr-input',value:current.provider||'',disabled:!writable||saving,onChange:function(event){setValue('textProvider',{provider:event.target.value,model:current.model||''});}}),ready?h('select',{className:'vr-input',value:current.model||'',disabled:!writable||saving||!current.provider,onChange:function(event){setValue('textProvider',{provider:current.provider||'',model:event.target.value});}},modelOptions(current.provider||'',current.model||'',false)):h('input',{className:'vr-input',value:current.model||'',disabled:!writable||saving,onChange:function(event){setValue('textProvider',{provider:current.provider||'',model:event.target.value});}})),invalidKeys.includes('textProvider')?h('p',{className:'vr-failed'},tx('Provider 和 model 必须同时填写，或同时留空恢复默认。','Provider and model must both be filled, or both left empty to restore the default.')):null);}
      function advancedPage(){var routing=toggleValue('routing',false),turnBudget=Number(value('visionTurnBudgetMs',0))||0,customBudget=turnBudget>0;return h(React.Fragment,null,title(tx('高级','Advanced'),tx('这些默认值对大多数用户已经合适。','Defaults are suitable for most users.')),card([h('h4',{className:'vr-ia-subtitle',key:'p'},tx('性能与稳定性','Performance & stability')),toggle('downscale',tx('自动缩放','Auto downscale')),numberField('downscaleMaxPixels',tx('图片像素上限','Image pixel limit'),null,1000,100000000),toggle('cache',tx('识图缓存','Vision answer cache')),numberField('cacheTtlSeconds',tx('缓存有效期（秒）','Cache TTL (seconds)'),null,0,31536000),numberField('cacheMaxEntries',tx('最大缓存数量','Maximum cached answers'),null,1,100000),h('h4',{className:'vr-ia-subtitle',key:'t'},tx('超时','Timeouts')),numberField('timeoutMs',tx('单次模型请求','Single model request'),tx('毫秒。','Milliseconds.'),1000,600000),numberField('visionTaskTimeoutMs',tx('单个视觉任务','Single visual task'),tx('包含该任务内部的重试和备用模型；不是每个后端各自一份。','Includes retries and fallbacks inside the task; it is not a fresh budget per backend.'),1000,180000),numberField('ocrTimeoutMs',tx('OCR 任务','OCR task'),null,1000,120000),h('div',{className:'vr-field',key:'budget'},fieldHead('visionTurnBudgetMs',tx('整轮视觉工具上限','Whole-turn vision-tool limit')),h('select',{className:'vr-input',value:customBudget?'custom':'unlimited',disabled:!writable||saving,onChange:function(event){setValue('visionTurnBudgetMs',event.target.value==='unlimited'?0:(turnBudget>0?turnBudget:180000));}},h('option',{value:'unlimited'},tx('不限制（推荐）','Unlimited (recommended)')),h('option',{value:'custom'},tx('自定义','Custom'))),customBudget?numberField('visionTurnBudgetMs',tx('上限（毫秒）','Limit (ms)'),null,10000,600000):null)]),card([h('h4',{className:'vr-ia-subtitle',key:'cost'},tx('模型顺序与成本','Model order & cost')),toggle('freeCloudFirst',tx('免费云模型优先','Try free cloud models first'))]),card([h('h4',{className:'vr-ia-subtitle',key:'scope'},tx('识图模式范围','Vision mode scope')),toggle('autoWrapProviders',tx('自动允许已启用模型使用识图','Automatically allow enabled models to use Vision mode')),wrappersEditor()]),card([h('h4',{className:'vr-ia-subtitle',key:'network'},tx('网络','Network')),h('p',{className:'vr-hint',key:'network-authority'},tx('默认沿用 DSH/Host 的网络出口；只有需要让视觉请求走不同出口时才填写下方覆盖。','By default Vision Router follows the DSH/Host network path. Use the override below only when vision requests need a different egress route.')),textField('proxy',tx('视觉专用代理覆盖','Vision-only proxy override'),tx('留空即沿用 DSH/Host；支持 http(s)://、socks5://，并兼容旧 socks5h://。','Leave empty to follow DSH/Host; supports http(s):// and socks5://, with legacy socks5h:// compatibility.')),textareaArray('proxyHosts',tx('视觉代理覆盖域名','Vision proxy override hosts'),tx('仅在上方覆盖非空时生效；每行一个，其余请求继续沿用 DSH/Host。','Used only when the override above is non-empty; one host per line. All other requests keep the DSH/Host path.'))]),card([h('h4',{className:'vr-ia-subtitle',key:'compat'},tx('兼容模式','Compatibility')),toggle('rewriteImages',tx('保护纯文本模型','Protect text-only models')),toggle('routing',tx('整轮视觉路由（旧工作流）','Whole-turn vision routing (legacy workflow)')),routing?toggle('reverseRouting',tx('纯文字消息继续使用聊天模型','Keep text-only messages on the chat model')):null,routing?textProviderEditor():null]),card([h('button',{type:'button',className:'vr-btn',key:'dev',onClick:function(){setOpen(Object.assign({},open,{developer:!open.developer}));}},open.developer?tx('隐藏开发者设置','Hide developer settings'):tx('显示开发者设置','Show developer settings')),open.developer?h('div',{className:'vr-ia-dev',key:'body'},toggle('progressiveTools',tx('渐进式工具暴露','Progressive tool exposure')),h('p',{className:'vr-hint',key:'progressive-restart'},tx('保存后需重启 DSH 才生效。','Restart DSH after saving for this change to take effect.')),toggle('stealth','Stealth'),textField('wrapperRoute',tx('包装路由名','Wrapper route name')),textField('chainRoute',tx('视觉链路由名','Vision chain route name')),textareaArray('extraVisionModels',tx('额外视觉能力标记','Extra vision capability labels'),tx('只有诊断发现模型未声明图片能力时才需要。','Needed only when diagnostics show missing image-capability metadata.'))):null]));}
      function diagnosticValue(label,valueText){return h('div',{className:'vr-ia-diag-row',key:label},h('span',null,label),h('strong',null,valueText));}
      function updatePanel(){if(!local)return null;var result=updateState.result,auto=result&&result.autoUpdate,current=result&&result.currentVersion?result.currentVersion:tx('检测中','Checking'),latest=result&&result.latestVersion?result.latestVersion:'—',available=result&&result.ok===true&&result.updateAvailable===true,profile=auto&&auto.profile?auto.profile:'web',manualVersion=result&&result.latestVersion?result.latestVersion:'<version>',spec='dsh-vision-router@'+manualVersion,pnpm='pnpm dsh plugin --profile '+profile+' add '+spec,npx='npx @deepseek-ai/dsh plugin --profile '+profile+' add '+spec;return card([h('h4',{className:'vr-ia-subtitle',key:'title'},tx('版本更新','Updates')),h('p',{className:'vr-hint',key:'status'},updateState.status==='running'?tx('正在检查更新…','Checking for updates…'):result&&result.ok===false?tx('更新检查失败：','Update check failed: ')+String(result.error||'unknown'):available?tx('发现新版本：v','Update available: v')+latest+tx('（当前 v',' (current v')+current+')':result&&result.ok===true?tx('已是最新版本 v','Up to date: v')+current:tx('尚未检查','Not checked yet')),h('div',{className:'vr-ia-actions',key:'actions'},h('button',{type:'button',className:'vr-btn',disabled:updateState.status==='running',onClick:function(){void runUpdateCheck(true);}},tx('检查更新','Check for updates')),available&&auto&&auto.supported===true&&auto.token?h('button',{type:'button',className:'vr-btn vr-btn-save',disabled:selfUpdateState.status==='running',onClick:function(){void runSelfUpdate();}},selfUpdateState.status==='running'?tx('更新中…','Updating…'):tx('一键更新','Update now')):null),selfUpdateState.status==='done'&&selfUpdateState.result?h('p',{className:'vr-hint',key:'updated'},tx('更新完成，请重启 DSH。','Update complete. Restart DSH.')):selfUpdateState.error?h('p',{className:'vr-failed',key:'uerr'},String(selfUpdateState.error)):null,available&&(!auto||auto.supported!==true)?h('div',{className:'vr-ia-manual',key:'manual'},h('p',{className:'vr-hint'},tx('当前安装方式不支持安全的一键更新，请使用与你当前 DSH 安装方式一致的命令：','This install method cannot be safely auto-updated. Use the command matching your DSH installation:')),h('code',{className:'vr-ia-code'},pnpm),h('code',{className:'vr-ia-code'},npx)):null]);}
      function diagnosticsPage(){var providerCount=groups.length,modelCount=groups.reduce(function(total,group){return total+arr(group&&group.models).length;},0),configured=chainRows().filter(function(row){return row&&row.provider&&row.model;}).length,ollama=obj(value('localOllama',{})),lm=obj(value('localLmStudio',{})),testText=!local?tx('仅本机可见','Local only'):testState.status==='running'?tx('检测中','Checking'):testState.status==='done'&&testState.result&&testState.result.ok===true?tx('连接正常','Connected'):testState.status==='done'?tx('连接失败','Failed'):tx('未检测','Not checked'),capsText=caps.status==='ready'?tx('正常','Ready'):caps.status==='loading'?tx('检测中','Checking'):caps.status==='error'?tx('不可用','Unavailable'):tx('未检测','Not checked');var rows=[[tx('设置协议','Settings contract'),String(value('settingsContractRevision','—'))],[tx('模型目录','Model catalog'),catalog.status==='ready'?tx('正常','Ready'):catalog.status==='loading'?tx('检测中','Checking'):tx('不可用','Unavailable')],[tx('图片能力元数据','Image capability metadata'),capsText],[tx('可选 Provider','Selectable providers'),String(providerCount)],[tx('可选模型','Selectable models'),String(modelCount)],[tx('已配置识图模型','Configured vision models'),String(configured)],[tx('内置免费兜底','Built-in free fallback'),toggleValue('freeFallback',true)?(caps.builtinFallback.length?tx('已启用，','Enabled, ')+caps.builtinFallback.length+tx(' 个模型',' models'):tx('已启用','Enabled')):tx('已关闭','Disabled')],[tx('后端连接','Backend connection'),testText],[tx('Ollama','Ollama'),(ollama.enabled===true?tx('已启用','Enabled'):tx('未启用','Disabled'))],[tx('LM Studio','LM Studio'),(lm.enabled===true?tx('已启用','Enabled'):tx('未启用','Disabled'))],[tx('桌面截图','Desktop capture'),(toggleValue('desktopScreenshot',false)?tx('已启用','Enabled'):tx('未启用','Disabled'))],[tx('网络出口','Network egress'),(String(value('proxy','')).trim()?tx('视觉专用覆盖','Vision-only override'):tx('DSH/Host（默认）','DSH/Host (default)'))],[tx('识图结果去向','Vision result destination'),tx('当前聊天模型（可能为云端）','Current chat model (may be remote)')],[tx('远程设置','Remote settings'),local?(toggleValue('allowRemoteSettings',true)?tx('已启用','Enabled'):tx('未启用','Disabled')):tx('继承 Host 权限','Host-authorized')]];function reportText(){return ['Vision Router diagnostics'].concat(rows.map(function(row){return row[0]+': '+row[1];}),['doctor: dsh-vision-router doctor']).join('\n');}async function copyReport(){try{if(typeof navigator!=='undefined'&&navigator.clipboard&&typeof navigator.clipboard.writeText==='function')await navigator.clipboard.writeText(reportText());setActionState({status:'copied'});}catch(error){setActionState({status:'error',error:error&&error.message?error.message:String(error)});}}return h(React.Fragment,null,title(tx('诊断','Diagnostics'),tx('状态页不会修改你的模型/路由设置；连接测试和更新操作会明确由按钮触发。','The status page does not change model or routing settings; connection tests and updates are explicit actions.')),card(rows.map(function(row){return diagnosticValue(row[0],row[1]);})),card([h('div',{className:'vr-ia-actions',key:'actions'},local?h('button',{type:'button',className:'vr-btn',disabled:testState.status==='running',onClick:function(){void runTestConnection();}},tx('测试连接','Test connection')):null,h('button',{type:'button',className:'vr-btn',onClick:function(){invalidateCatalog();}},tx('重新检测模型','Re-detect models')),local?h('button',{type:'button',className:'vr-btn',onClick:function(){void openLogs();}},tx('打开日志文件夹','Open logs folder')):null,h('button',{type:'button',className:'vr-btn',onClick:function(){void copyReport();}},tx('复制诊断信息','Copy diagnostics'))),h('p',{className:'vr-hint',key:'doctor'},tx('需要完整 DSH 版本、安装、Profile、运行时路由和会话诊断时执行：dsh-vision-router doctor','For the full DSH version, installation, profile, runtime-route, and session report, run: dsh-vision-router doctor')),testState.status==='done'&&testState.result&&testState.result.ok!==true?h('p',{className:'vr-failed',key:'testerr'},String(testState.result.error||tx('连接测试失败','Connection test failed'))):null,actionState.status==='error'?h('p',{className:'vr-failed',key:'aerr'},String(actionState.error||'unknown')):null]),updatePanel());}

      var pages=[['general',tx('常规','General')],['strategy',tx('识图策略','Vision strategy')],['local',tx('本地与设备','Local & device')],['advanced',tx('高级','Advanced')],['diagnostics',tx('诊断','Diagnostics')]];
      var content=page==='strategy'?strategyPage():page==='local'?localPageContent():page==='advanced'?advancedPage():page==='diagnostics'?diagnosticsPage():generalPage();
      return h('div',{className:'vr-settings-ia-root','data-vr-settings-ia':'1'},snapshot.writable!==true?h('div',{className:'vr-ia-readonly'},tx('当前设置提供方只读。','The current settings provider is read-only.')):null,h('div',{className:'vr-ia-shell'},h('nav',{className:'vr-ia-nav','aria-label':tx('Vision Router 设置分类','Vision Router settings categories')},pages.map(function(item){return h('button',{type:'button',key:item[0],className:'vr-ia-nav-item'+(page===item[0]?' vr-ia-nav-active':''),onClick:function(){setPage(item[0]);}},item[1]);})),h('main',{className:'vr-ia-main'},content)),dirty?h('div',{className:'vr-ia-savebar'},h('span',{className:valid?'vr-hint':'vr-failed'},valid?tx('有未保存的修改','Unsaved changes'):tx('有设置值不完整或超出允许范围','Some settings are incomplete or outside the allowed range')),h('div',{className:'vr-ia-save-actions'},h('button',{type:'button',className:'vr-btn',disabled:saving,onClick:discard},tx('放弃','Discard')),h('button',{type:'button',className:'vr-btn vr-btn-save',disabled:!valid||!writable||saving,onClick:function(){void save();}},saving?tx('保存中…','Saving…'):tx('保存','Save')))):saveState.status==='saved'?h('div',{className:'vr-ia-toast'},tx('已保存','Saved')):saveState.status==='error'?h('div',{className:'vr-ia-toast vr-failed'},tx('保存失败：','Save failed: ')+String(saveState.error||'unknown')):actionState.status==='copied'?h('div',{className:'vr-ia-toast'},tx('诊断信息已复制','Diagnostics copied')):null);
    };
  }

  function wrapSlots(slots,React,helpers){if(!slots||(typeof slots!=='object'&&typeof slots!=='function'))return slots;var IA=makeComponent(React,helpers);return new Proxy(slots,{get:function(target,property){if(property==='register'){var register=Reflect.get(target,property,target);if(typeof register!=='function')return register;return function(options,component){var args=Array.prototype.slice.call(arguments);if(options&&options.name==='settings.section'&&options.id===SECTION_ID&&component)args[1]=IA;return register.apply(target,args);};}var value=Reflect.get(target,property,target);return typeof value==='function'?value.bind(target):value;}});}
  function wrapContext(ctx,React,helpers){if(!ctx||typeof ctx!=='object')return ctx;var slots=wrapSlots(ctx.slots,React,helpers),locale=wrapLocale(ctx.locale);return new Proxy(ctx,{get:function(target,property){if(property==='slots')return slots;if(property==='locale')return locale;var value=Reflect.get(target,property,target);return typeof value==='function'?value.bind(target):value;}});}
  function patchLoader(loader){if(!loader||(typeof loader!=='object'&&typeof loader!=='function'))return;if(typeof loader.load==='function'&&!loader.load.__visionRouterSettingsIA){var original=loader.load;function load(spec){if(spec&&spec.id===TARGET&&typeof spec.factory==='function'){var factory=spec.factory;spec=Object.assign({},spec,{factory:function(require){var exports=factory(require),React;try{React=require('react');}catch(_){React=undefined;}if(React&&exports&&typeof exports.apply==='function'&&!exports.apply.__visionRouterSettingsIA){var apply=exports.apply;var wrappedApply=function(ctx){var rest=Array.prototype.slice.call(arguments,1);return apply.apply(exports,[wrapContext(ctx,React,exports)].concat(rest));};Object.defineProperty(wrappedApply,'__visionRouterSettingsIA',{value:true});exports.apply=wrappedApply;}return exports;}});}return original.call(loader,spec);}Object.defineProperty(load,'__visionRouterSettingsIA',{value:true});loader.load=load;}}
  function install(){if(window.__ModuleLoader__){patchLoader(window.__ModuleLoader__);return;}var descriptor=Object.getOwnPropertyDescriptor(window,'__ModuleLoader__');if(descriptor&&descriptor.configurable===false)return;var stored;Object.defineProperty(window,'__ModuleLoader__',{configurable:true,enumerable:true,get:function(){return stored;},set:function(value){stored=value;patchLoader(value);Object.defineProperty(window,'__ModuleLoader__',{configurable:true,enumerable:true,writable:true,value:stored});}});}
  try{install();}catch(_){}
})();`

const SETTINGS_IA_STYLE = String.raw`
.vr-settings-ia-root{width:100%;min-width:0}.vr-ia-shell{display:grid;grid-template-columns:158px minmax(0,1fr);gap:18px;align-items:start}.vr-ia-nav{position:sticky;top:12px;display:flex;flex-direction:column;gap:4px;padding:4px}.vr-ia-nav-item{border:0;background:transparent;color:inherit;text-align:left;padding:9px 11px;border-radius:9px;font:inherit;cursor:pointer;opacity:.72}.vr-ia-nav-active{background:color-mix(in srgb,currentColor 10%,transparent);font-weight:650;opacity:1}.vr-ia-main{min-width:0}.vr-ia-section-head{margin:0 0 12px}.vr-ia-title{margin:0 0 4px;font-size:18px}.vr-ia-card{margin-bottom:12px}.vr-ia-toggle-row,.vr-ia-backend-head,.vr-ia-diag-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:10px 0}.vr-ia-diag-row+.vr-ia-diag-row,.vr-ia-toggle-row+.vr-ia-toggle-row{border-top:1px solid color-mix(in srgb,currentColor 10%,transparent)}.vr-ia-grow{min-width:0;flex:1}.vr-ia-status strong{font-size:15px}.vr-ia-chain-summary{margin:8px 0 0;font-size:12px;opacity:.74}.vr-ia-subtitle{margin:12px 0 8px;font-size:14px}.vr-ia-subgrid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.vr-ia-textarea{min-height:88px;resize:vertical}.vr-ia-field-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:5px}.vr-ia-badges{display:flex;align-items:center;gap:6px}.vr-ia-badge{font-size:10px;opacity:.65}.vr-ia-readonly{margin:0 0 10px;padding:8px 10px;border-radius:9px;background:color-mix(in srgb,currentColor 7%,transparent);font-size:12px}.vr-ia-savebar{position:sticky;bottom:10px;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px;padding:10px 12px;border:1px solid color-mix(in srgb,currentColor 14%,transparent);border-radius:11px;background:color-mix(in srgb,Canvas 94%,transparent);backdrop-filter:blur(10px)}.vr-ia-save-actions,.vr-ia-actions{display:flex;gap:8px;flex-wrap:wrap}.vr-ia-toast{margin-top:10px;font-size:12px;opacity:.75}.vr-ia-dev{margin-top:12px}.vr-ia-manual{display:flex;flex-direction:column;gap:7px;margin-top:10px}.vr-ia-code{display:block;overflow:auto;white-space:pre;padding:8px 10px;border:1px solid color-mix(in srgb,currentColor 12%,transparent);border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:11px}.vr-settings-ia-root .vr-chain-row{align-items:center}.vr-settings-ia-root .vr-field{margin-bottom:10px}
@media (max-width:760px){.vr-ia-shell{grid-template-columns:1fr;gap:10px}.vr-ia-nav{position:static;flex-direction:row;overflow:auto;padding:0 0 4px}.vr-ia-nav-item{white-space:nowrap}.vr-ia-subgrid{grid-template-columns:1fr}.vr-ia-savebar{bottom:6px}}
`

export function injectSettingsIaClientPrelude(html) {
  const withStyle = injectClientStyleHtml(html, CLIENT_MARK, SETTINGS_IA_STYLE)
  return injectClientCarrierHtml(withStyle, CLIENT_MARK, SETTINGS_IA_CLIENT_PRELUDE)
}

export function installSettingsIaClientPrelude(ctx) {
  installClientScriptCarriers(ctx, {
    marker: CLIENT_MARK,
    prelude: SETTINGS_IA_CLIENT_PRELUDE,
    label: 'vision-router: Settings IA client prelude',
    injectHtml: injectSettingsIaClientPrelude,
    style: { marker: CLIENT_MARK, text: SETTINGS_IA_STYLE },
  })
}
