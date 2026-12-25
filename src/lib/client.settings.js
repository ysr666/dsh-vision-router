// DVR Settings owns its final React tree. No boot-time Loader or slot interception.
// The package build copies this ordinary browser chunk directly.
window.__ModuleLoader__.load({
  id: 'dsh-vision-router',
  chunk: 'client.settings.js',
  factory() {
  function openSettingsModal(node){
    if(!node||typeof node.showModal!=='function')return false;
    try{
      if(!node.open)node.showModal();
      return node.open===true&&(typeof node.matches!=='function'||node.matches(':modal'));
    }catch(_){return false;}
  }
  function patchSettingsCopy(namespace,dictionaries){
    if(namespace!=='vision-router'||!dictionaries||typeof dictionaries!=='object')return dictionaries;
    var next=Object.assign({},dictionaries);
    if(next.zh&&typeof next.zh==='object')next.zh=Object.assign({},next.zh,{
      quickStartTitle:'聊天模型和识图模型分开设置',
      quickStartBody:'聊天模型在聊天页选择；需要看图时点击输入框旁的「👁 识图」。这里仅设置负责读取图片的模型。',
      onboardingBody:'让正在使用的 AI 更好地理解图片。无需更换聊天模型；可以直接体验，也可以配置自己的识图模型。',
      onboardingStep1Title:'让你的 AI 更好地看图',
      onboardingStep1Body:'无需更换正在使用的聊天模型。纯文本模型可以借助 Vision Router 理解图片；原本能看图的模型也能获得 OCR、定位、裁剪等额外视觉工具。',
      onboardingStep2Title:'选择适合你的识图方式',
      onboardingStep2Body:'按需识图更省请求；深度识图先看整体，再查细节，可能增加耗时和用量。之后可随时切换。',
      onboardingStep3Title:'选择开始方式',
      onboardingStep3Body:'这里只选择下一步，不会启用服务。云端会上传图片、裁剪和提示词。敏感材料请先确认仅本地视觉生效；结果文字仍可能出网。',
      onboardingStep4Title:'开始第一次识图',
      onboardingStep4Body:'点击输入框旁的「👁 识图」，上传非敏感图片并提问。不需要先做能力测评。',
      guideStep1Title:'第 1 步 · 选择聊天模型并认识识图',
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
      onboardingStep2Body:'On-demand vision uses fewer requests. Deep vision scans first, then investigates details, which may add time and usage. Switch anytime in Settings.',
      onboardingStep3Title:'Choose how to get started',
      onboardingStep3Body:'Choose your next step without enabling a service. Cloud vision uploads images, crops and prompts. For sensitive material, verify Local-only vision is active; result text may still leave the device.',
      onboardingStep4Title:'Try your first image',
      onboardingStep4Body:'Enable Vision beside the composer, attach a non-sensitive image and ask. Capability testing is not required.',
      guideStep1Title:'Step 1 · Choose your chat model and find Vision',
      guideStep1Body:'The chat-model selector and “👁 Vision” control beside the input are highlighted. Choose your normal chat model and use “👁 Vision” when an image needs inspection. Click Next when ready.',
      guidePromptNavBody:'Click the highlighted Vision Router settings entry (or press Next). Add your own models, connect a local model, or keep the free service on the home page.',
      guideChainTitle:'Step 2 · Ready to try vision',
      guideChainBody:'Keep the built-in service or configure your own models. Capability testing is optional. Save any changes and continue to try vision in chat.'
    });
    return next;
  }

// Catalog discovery belongs to this plugin activation, not to the global Loader.
// Keep the provider-directory ownership fence and demand-aware discovery from the old client.
function createLiveCatalogOwner(ctx) {
  var ENDPOINT='/_dsh/vision-router/live-models';
  var MANUAL_MODEL_ID='__vision_router_manual_model__';
  var MANUAL_MODEL_LABEL='手动输入模型 ID… / Enter model ID…';
  var fullCatalogDemanded=false;
  function cleanProviders(snapshot) {
    return snapshot && snapshot.ok === true && Array.isArray(snapshot.providers) ? snapshot.providers : [];
  }

  function rpcValue(body) {
    if (body && typeof body === 'object' && body.result && typeof body.result === 'object') {
      return body.result.ok === true ? body.result.value : undefined;
    }
    return body;
  }

  function replaceCatalogValue(body, value) {
    if (body && typeof body === 'object' && body.result && typeof body.result === 'object') {
      return Object.assign({}, body, { result: Object.assign({}, body.result, { value: value }) });
    }
    return value;
  }

  function activeProviderDirectory(body) {
    var value = rpcValue(body);
    var rows = value && Array.isArray(value.providers) ? value.providers : [];
    return rows.filter(function(entry) {
      return entry && entry.active === true && typeof entry.provider === 'string' && entry.provider !== '';
    });
  }


  function mergeCatalog(body, snapshot, providerDirectoryBody) {
    var value = rpcValue(body);
    if (!value || typeof value !== 'object') return body;
    var originalGroups = Array.isArray(value.groups) ? value.groups : [];
    var groups = originalGroups.map(function(group) {
      if (!group || typeof group !== 'object') return group;
      return Object.assign({}, group, { models: Array.isArray(group.models) ? group.models.slice() : [] });
    });
    var groupByProvider = new Map();
    var hasEnumeratedModels = new Set();
    groups.forEach(function(group) {
      if (!group || typeof group.id !== 'string' || !group.id) return;
      groupByProvider.set(group.id, group);
      if (Array.isArray(group.models) && group.models.length > 0) hasEnumeratedModels.add(group.id);
    });

    // Live /models discovery remains additive inside an actually active DSH
    // provider. The provider directory is the ownership fence: discovery may
    // reveal new model ids for that provider, but it may never recreate a
    // provider the user removed. When the directory is temporarily unavailable,
    // an existing llm.models group is sufficient fail-soft evidence of presence.
    var providerValue = rpcValue(providerDirectoryBody);
    var directoryKnown = !!providerValue && Array.isArray(providerValue.providers);
    var activeProviders = activeProviderDirectory(providerDirectoryBody);
    var activeProviderIds = new Set(activeProviders.map(function(entry){ return entry.provider; }));
    var liveByProvider = new Map();
    cleanProviders(snapshot).forEach(function(live) {
      if (!live || typeof live.provider !== 'string' || !live.provider || !Array.isArray(live.models)) return;
      liveByProvider.set(live.provider, live);
    });

    function mergeLiveModels(provider, group) {
      if (!group) return false;
      if (directoryKnown && !activeProviderIds.has(provider)) return false;
      var live = liveByProvider.get(provider);
      if (!live || !Array.isArray(live.models) || live.models.length === 0) return false;
      // A stale cache can still fill an otherwise empty, known provider group,
      // but it cannot expand a non-empty DSH catalog with old endpoint ids.
      if (live.stale === true && hasEnumeratedModels.has(provider)) return false;
      var seen = new Set((Array.isArray(group.models) ? group.models : []).map(function(model){ return model && model.id; }).filter(Boolean));
      var changed = false;
      live.models.forEach(function(model) {
        if (!model || typeof model.id !== 'string' || !model.id || seen.has(model.id)) return;
        seen.add(model.id);
        changed = true;
        group.models.push({
          provider: provider,
          id: model.id,
          name: typeof model.name === 'string' && model.name ? model.name : model.id,
          visionRouterLiveDiscovered: true
        });
      });
      if (group.models.length > 0) hasEnumeratedModels.add(provider);
      return changed;
    }

    // Existing DSH groups may receive fresh endpoint-discovered model ids. This
    // is the automatic-discovery behavior Vision Router historically exposed.
    groups.forEach(function(group) {
      if (!group || typeof group.id !== 'string' || !group.id) return;
      mergeLiveModels(group.id, group);
    });

    activeProviders.forEach(function(entry) {
      var provider = entry.provider;
      var group = groupByProvider.get(provider);
      if (!group) {
        group = {
          id: provider,
          name: typeof entry.displayName === 'string' && entry.displayName ? entry.displayName : provider,
          models: [],
          visionRouterProviderDirectory: true
        };
        groupByProvider.set(provider, group);
        groups.push(group);
      } else if ((!group.name || group.name === group.id) && typeof entry.displayName === 'string' && entry.displayName) {
        group.name = entry.displayName;
      }

      mergeLiveModels(provider, group);

      var seen = new Set((Array.isArray(group.models) ? group.models : []).map(function(model){ return model && model.id; }).filter(Boolean));

      // Provider presence and model enumeration are separate DSH contracts.
      // Keep an active provider selectable even when both llm.models and live
      // endpoint discovery cannot enumerate its accepted model ids.
      if (!hasEnumeratedModels.has(provider) && !seen.has(MANUAL_MODEL_ID)) {
        group.models.push({
          provider: provider,
          id: MANUAL_MODEL_ID,
          name: MANUAL_MODEL_LABEL,
          visionRouterManualEntry: true
        });
      }
    });

    return replaceCatalogValue(body, Object.assign({}, value, { groups: groups }));
  }
  function createLiveClient() {
    var listeners = new Set();
    var snapshot;
    var inFlight;
    var demandEpoch = 0;
    var inFlightFull = false;
    var pendingFull = false;
    var activeController;
    var activeDeadline;
    var pollTimer;
    var pollFull = false;
    var disposed = false;
    var pollBudget = 30;
    var refreshAllowed = true;
    // Endpoint discovery updates refreshing on every queue/poll transition.
    // Treat those as transport progress, not catalog invalidations. Otherwise
    // the settings card receives a synthetic llm/adapters-updated event every
    // ~400ms, clears both model/capability state, and the dropdown visibly
    // jumps between loading/ready while the user is trying to select a model.
    // Accumulate real snapshot changes and publish exactly once when the batch
    // settles with refreshing === false.
    var pendingEmit = false;

    function emit() {
      listeners.forEach(function(registration) { try { registration.listener(); } catch (_) {} });
    }

    function sameSnapshot(left, right) {
      if (!left || !right) return left === right;
      // refreshing is deliberately ignored: it is progress state, not model
      // membership. Version/discoveredAt change only when usable catalog data
      // changes and therefore are the correct invalidation evidence.
      if (left.version !== right.version) return false;
      var a = cleanProviders(left);
      var b = cleanProviders(right);
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) {
        if (a[i].provider !== b[i].provider || a[i].discoveredAt !== b[i].discoveredAt) return false;
      }
      return true;
    }

    function schedulePoll(full) {
      if (disposed || listeners.size === 0 || pollBudget <= 0 || (full && !refreshAllowed)) return;
      if (full) pollFull = true;
      if (pollTimer !== undefined) return;
      pollBudget -= 1;
      pollTimer = setTimeout(function() {
        pollTimer = undefined;
        var requestFull = pollFull;
        pollFull = false;
        void refresh(requestFull, true);
      }, 400);
    }

    function resumeDemand() {
      if (disposed || !fullCatalogDemanded || !refreshAllowed) return;
      if (pollBudget <= 0) pollBudget = 30;
      schedulePoll(true);
    }

    async function refresh(requestRefresh, fromPoll) {
      if (disposed || listeners.size === 0 || typeof fetch !== 'function') return snapshot;
      var full = requestRefresh !== false && refreshAllowed;
      if (full && !fromPoll) pollBudget = 30;
      if (inFlight) {
        // A passive mount/poll must never swallow a user-triggered refresh.
        if (full && !inFlightFull) pendingFull = true;
        return inFlight;
      }
      inFlightFull = full;
      var epoch = demandEpoch;
      function current(){return !disposed && epoch === demandEpoch && listeners.size > 0;}
      // Publish the flight before invoking fetch: even a synchronous throw
      // must not strand an already-settled promise in the single-flight slot.
      inFlight = Promise.resolve().then(async function() {
        var deadline;
        try {
          if (!current()) return snapshot;
          var controller = typeof AbortController === 'function' ? new AbortController() : undefined;
          activeController = controller;
          // One deadline spans headers and JSON consumption. Retiring the
          // owner also settles this race even if an injected transport fails
          // to cooperate with AbortSignal; late results remain fenced.
          var deadlinePromise = new Promise(function(_resolve,reject){
            deadline={reject:reject,timer:setTimeout(function(){if(controller)controller.abort();reject(new Error('model catalog request timed out'));},1200)};
          });
          activeDeadline=deadline;
          // Observe retirement even if a synchronous injected fetch throws.
          void deadlinePromise.catch(function(){});
          var response = await Promise.race([fetch(ENDPOINT + '?refresh=' + (full ? '1' : '0'), {
            method: 'GET',
            headers: { accept: 'application/json' },
            signal: controller && controller.signal
          }),deadlinePromise]);
          if (!current()) return snapshot;
          if (!response || !response.ok) {
            if (fullCatalogDemanded) schedulePoll(true);
            return snapshot;
          }
          var next = await Promise.race([response.json(),deadlinePromise]);
          if (!current()) return snapshot;
          if (!next || next.ok !== true) {
            if (fullCatalogDemanded) schedulePoll(true);
            return snapshot;
          }
          refreshAllowed = next.refreshAllowed !== false;
          var changed = !sameSnapshot(snapshot, next);
          snapshot = next;
          if (changed) pendingEmit = true;
          // During a real Host recompose, a new manager may answer before it
          // has received the earlier settings demand. Reassert only the intent.
          if (fullCatalogDemanded && refreshAllowed && next.fullDiscoveryRequested === false) {
            schedulePoll(true);
          } else if (next.refreshing) {
            schedulePoll(false);
          } else {
            if (!pendingFull && pollTimer === undefined) pollBudget = 0;
            if (pendingEmit) {
              pendingEmit = false;
              emit();
            }
          }
          return snapshot;
        } catch (_) {
          if (current() && fullCatalogDemanded) schedulePoll(true);
          return snapshot;
        } finally {
          if(deadline){clearTimeout(deadline.timer);if(activeDeadline===deadline)activeDeadline=undefined;}
          // A retired response (including its cleanup) has no authority over
          // the next mounted consumer's flight, polling or cached snapshot.
          if (epoch === demandEpoch) {
            inFlight = undefined;
            activeController = undefined;
            inFlightFull = false;
            if (pendingFull) {
              pendingFull = false;
              if (current()) void refresh(true, true);
            }
          }
        }
      });
      return inFlight;
    }

    function retireDemand(){
      demandEpoch++;
      var controller = activeController, deadline=activeDeadline;
      activeController = undefined;
      activeDeadline = undefined;
      if(deadline){clearTimeout(deadline.timer);deadline.reject(new Error('model catalog demand retired'));}
      inFlight = undefined;
      inFlightFull = false;
      fullCatalogDemanded = false;
      pendingFull = false;
      pendingEmit = false;
      pollFull = false;
      if (pollTimer !== undefined) clearTimeout(pollTimer);
      pollTimer = undefined;
      if (controller) controller.abort();
    }

    return {
      augment: function(body, providerDirectoryBody) {
        if (listeners.size > 0) {
          fullCatalogDemanded = true;
          void refresh(true);
        }
        return mergeCatalog(body, snapshot, providerDirectoryBody);
      },
      refresh: refresh,
      resumeDemand: resumeDemand,
      subscribe: function(listener) {
        if (typeof listener !== 'function') return function(){};
        // Each subscription owns its own registration, even for a reused callback.
        var registration={listener:listener};
        listeners.add(registration);
        return function(){
          if (!listeners.delete(registration) || listeners.size !== 0) return;
          retireDemand();
        };
      },
      dispose: function() {
        disposed = true;
        listeners.clear();
        retireDemand();
      }
    };
  }


  // The Host owns model selection and catalog data. Pin the supported
  // access path, not the service instance; a refused or withdrawn RPC
  // must never be retried through another authority.
  function methodOf(read,method){
    try{var service=read(),fn=service&&service[method];return typeof fn==='function'?fn.bind(service):undefined;}catch(_){return undefined;}
  }
  function catalogReader(namespace,method){
    var readers=[function(){return typeof ctx.get==='function'?ctx.get('remote.'+namespace):undefined;},function(){return ctx.remote&&ctx.remote[namespace];}];
    for(var i=0;i<readers.length;i++){
      var read=readers[i];
      if(methodOf(read,method))return function(){
        var invoke=methodOf(read,method);
        if(!invoke)throw Error('Host model catalog is no longer available');
        return invoke();
      };
    }
  }
  var hostCatalog=catalogReader('models','catalog')||catalogReader('session','modelCatalog');
  function checkedCatalog(body){
    if(body&&typeof body.ok==='boolean')body={result:body};
    if(body&&body.result&&body.result.ok!==true)throw Error(body.result.error&&body.result.error.message||'Host model catalog refused');
    var value=rpcValue(body);
    if(!value||!Array.isArray(value.groups))throw Error('Invalid Host model catalog');
    return body;
  }
  var live=createLiveClient(),stops=[];
  function resume(){live.resumeDemand();}
  try{if(ctx.remote&&typeof ctx.remote.$on==='function'){stops.push(ctx.remote.$on('settings/document-updated',resume));stops.push(ctx.remote.$on('llm/adapters-updated',resume));}}catch(_){}
  try{if(typeof ctx.on==='function')stops.push(ctx.on('connection/reset',resume));}catch(_){}
  // The chat composer never owns Settings catalog discovery. Start only on
  // an actual mounted Settings consumer; closing it stops polling and demand.
  return {
    async read(connection){
      var llm=connection&&connection.api&&connection.api.llm;
      if(!hostCatalog&&(!llm||typeof llm.models!=='function'))throw new Error('Host model catalog unavailable');
      var results=await Promise.all([Promise.resolve().then(function(){return hostCatalog?hostCatalog():llm.models({});}).then(checkedCatalog),llm&&typeof llm.providers==='function'?Promise.resolve().then(function(){return llm.providers({});}).catch(function(){return undefined;}):Promise.resolve(undefined)]);
      return live.augment(results[0],results[1]);
    },
    subscribeInvalidations:function(listener){
      var remote=ctx.remote,subscriptions=[];
      if(!remote||typeof remote.$on!=='function')return function(){};
      ['llm/adapters-updated','settings/document-updated',hostCatalog?'credentials/reference-updated':'credentials/updated'].forEach(function(event){try{subscriptions.push(remote.$on(event,listener));}catch(_){}});
      return function(){subscriptions.splice(0).forEach(function(stop){try{if(typeof stop==='function')stop();}catch(_){}});};
    },
    subscribe:live.subscribe,
    dispose:function(){live.dispose();stops.splice(0).forEach(function(stop){try{if(typeof stop==='function')stop();}catch(_){}});}
  };
}
  function stableIdHash(value) {
    var text = String(value || '');
    var hash = 2166136261;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash >>> 0;
  }

  function settingsSectionOrder(slots, id) {
    // Keep third-party settings in a dedicated high-order band, after DSH's
    // built-in General / Models / Plugins / Agent Presets rows. The full
    // stable 32-bit plugin-id hash makes an accidental same-order tie between
    // independent plugins extremely unlikely. If an already-registered plugin
    // still occupies that exact value, walk forward deterministically until a
    // free order is found. DSH currently sorts settings rows by numeric order
    // only, so this is the strongest conflict avoidance available to a plugin.
    var order = 1000000 + stableIdHash(id);
    try {
      if (!slots || typeof slots.entries !== 'function') return order;
      var used = new Set();
      var entries = slots.entries('settings.section');
      if (entries && typeof entries[Symbol.iterator] === 'function') {
        Array.from(entries).forEach(function(entry) {
          var options = entry && entry.options;
          if (!options || options.id === id || !Number.isFinite(options.order)) return;
          used.add(options.order);
        });
      }
      while (used.has(order)) order += 1;
    } catch (_) {}
    return order;
  }



function createSettingsComponent(React, helpers) {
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



  function fallbackCommit(scope,plan){
    var failures=[],landedFields=[];
    function inspect(item){var snap;try{snap=scope.getSnapshot();}catch(error){return {error:{field:item.key,operation:item.run.clear?'unset':'set',reason:'readback-error',detail:error&&error.message?error.message:String(error)}};}var user=snap&&snap.user,stored=hasOwn(user,item.key),ok=item.run.clear?!stored:stored&&readbackEqual(item.key,user[item.key],item.run.value);return {ok:ok,stored:stored};}
    function write(item){return item.run.clear?scope.unset(item.key):scope.set(item.key,item.run.value);}
    return (async function(){for(var p=0;p<plan.length;p+=1){var item=plan[p],operation=item.run.clear?'unset':'set',success=false,terminal;for(var attempt=0;attempt<2&&!success;attempt+=1){try{await write(item);}catch(error){terminal={field:item.key,operation:operation,reason:error&&error.code==='settings-conflict'?'settings-conflict':'write-error',detail:error&&error.message?error.message:String(error)};break;}var check=inspect(item);if(check.error){terminal=check.error;break;}if(check.ok){success=true;break;}if(attempt===0&&typeof scope.load==='function'){try{await scope.load();}catch(_){}check=inspect(item);if(check.error){terminal=check.error;break;}if(check.ok){success=true;break;}}terminal={field:item.key,operation:operation,reason:'readback-mismatch',detail:item.run.clear?'field remained present in the user layer':check.stored?'stored user-layer value differs from the requested value':'field is absent from the user layer'};}if(success)landedFields.push(item.key);else failures.push(terminal||{field:item.key,operation:operation,reason:'readback-mismatch',detail:'write did not become visible in the user layer'});}return {landed:failures.length===0,failed:failures.length!==0,landedFields:landedFields,failures:failures};})();
  }

  var text=tx;
  var SCORE_ORDER=['structured','ocr','document','grounding','general'];
  var LABELS={structured:['结构化','Structured'],ocr:['OCR','OCR'],document:['文档','Document'],grounding:['定位','Grounding'],general:['通用','General']};
  // Only published JSON snapshots are indexed; one-off responses retain the
  // scan path. The store never mutates a published body or its rows.
  var benchmarkSnapshotIndexes=new WeakMap();
  function jobOrder(a,b){
    var rank=function(j){return j.state==='running'?0:j.state==='queued'?1:2;};
    return rank(a)-rank(b)||Number(a.profileDiagnostic===true)-Number(b.profileDiagnostic===true)||Number(b.enqueuedAt||0)-Number(a.enqueuedAt||0);
  }
  function prepareBenchmarkSnapshot(body){
    var candidates=new Map(),jobs=new Map();
    arr(body.candidates).forEach(function(c){
      if(!c)return;
      var models=candidates.get(c.provider);
      if(!models){models=new Map();candidates.set(c.provider,models);}
      if(!models.has(c.model))models.set(c.model,c);
    });
    arr(body.jobs).forEach(function(j){
      if(!j)return;
      var deployments=jobs.get(j.key);
      if(!deployments){deployments=new Map();jobs.set(j.key,deployments);}
      var rows=deployments.get(j.fingerprint);
      if(!rows){rows=[];deployments.set(j.fingerprint,rows);}
      rows.push(j);
    });
    jobs.forEach(function(deployments){deployments.forEach(function(rows){rows.sort(jobOrder);});});
    benchmarkSnapshotIndexes.set(body,{candidates:candidates,jobs:jobs});
    return body;
  }
  function findCandidate(body,selection){
    var index=body&&benchmarkSnapshotIndexes.get(body);
    if(index)return index.candidates.get(selection.provider)?.get(selection.model);
    return arr(body&&body.candidates).find(function(c){return c&&c.provider===selection.provider&&c.model===selection.model;});
  }
  function setData(control,key,value){control[key]=value;}
  function setStatus(control,message,detail){control.status=message;control.detail=detail||message;}
  function setPrimary(control,label,action,visible,disabled){control.label=label;control.action=action;control.visible=visible!==false;control.disabled=disabled===true;}
  function setProgress(control,completed,total){control.total=Number(total)>0?Number(total):0;control.completed=Math.min(control.total,Math.max(0,Number(completed)||0));}
  function latestJob(body,key,fingerprint){
    if(!body||!Array.isArray(body.jobs)||!key)return undefined;
    var index=benchmarkSnapshotIndexes.get(body);
    if(index)return index.jobs.get(key)?.get(fingerprint)?.[0];
    return body.jobs.filter(function(j){return j&&j.key===key&&j.fingerprint===fingerprint;}).sort(jobOrder)[0];
  }
  // The picker displays the first 30 results and one overflow bit. Reading
  // more than 31 matches cannot affect that projection or selection status.
  function boundedSearch(entries,tokens){
    var matches=[];
    for(var i=0;i<entries.length;i++){
      var entry=entries[i];
      if(tokens.every(function(token){return entry.hay.indexOf(token)>=0;})){
        matches.push(entry);
        if(matches.length===31)break;
      }
    }
    return matches;
  }
  // Datalist displays exactly the first 60 eligible matches, without overflow UI.
  function boundedModelIdMatches(models,current){
    var needle=String(current||'').toLowerCase(),matches=[];
    models=arr(models);
    for(var i=0;i<models.length;i++){
      var model=models[i];
      if(!model||!model.id||model.id==='__vision_router_manual_model__')continue;
      if(needle&&!String(model.id).toLowerCase().includes(needle)&&!String(model.name||'').toLowerCase().includes(needle))continue;
      matches.push(model);
      if(matches.length===60)break;
    }
    return matches;
  }
  function presentationBackground(candidate){
    var presentation=candidate&&candidate.presentation;
    var background=presentation&&presentation.background;
    return background&&typeof background==='object'?background:undefined;
  }
  function modeText(mode){
    return mode === 'full' ? text('能力测评', 'Capability test') : text('历史测评任务', 'Legacy test');
  }
  function seconds(ms){
    var n = Number(ms); if (!Number.isFinite(n) || n < 0) return '';
    return n < 1000 ? Math.round(n) + 'ms' : (n / 1000).toFixed(n < 10000 ? 1 : 0) + 's';
  }
  function ageText(at){
    var n = Number(at); if (!Number.isFinite(n) || n <= 0) return '';
    var days = Math.max(0, Math.floor((Date.now() - n) / 86400000));
    return days === 0 ? text('刚刚', 'just now') : text(days + '天前', days + 'd ago');
  }
  function axisLabel(axis){ var pair = LABELS[axis] || [axis, axis]; return zh() ? pair[0] : pair[1]; }
  function coverageOf(measured){
    if (!measured) return [];
    if (Array.isArray(measured.measuredAxes)) return SCORE_ORDER.filter(function(a){ return measured.measuredAxes.indexOf(a) >= 0; });
    if (Array.isArray(measured.coverage)) return SCORE_ORDER.filter(function(a){ return measured.coverage.indexOf(a) >= 0; });
    var scores = measured.scores || {};
    return SCORE_ORDER.filter(function(a){ return typeof scores[a]==='number' && Number.isFinite(scores[a]); });
  }
  function coverageText(measured){
    var items = coverageOf(measured); return items.length ? items.map(axisLabel).join(' / ') : text('无已测能力', 'No measured axes');
  }
  function coverageKindText(measured){
    var axes = coverageOf(measured);
    var full = measured && (measured.coverageKind === 'full' || axes.length === SCORE_ORDER.length);
    if (full) return text('完整能力', 'Full capability profile');
    var basic = axes.indexOf('ocr') >= 0 && axes.indexOf('general') >= 0;
    return basic ? text('基本能力', 'Basic capability profile') : text('部分能力', 'Partial capability profile');
  }
  function axisMeasuredAt(measured, axis){
    var map = measured && measured.measuredAtByAxis;
    var value = Number(map && map[axis]);
    if (Number.isFinite(value) && value > 0) return value;
    value = Number(measured && measured.measuredAt);
    return Number.isFinite(value) && value > 0 ? value : undefined;
  }
  function axisStateText(measured,axis){
    var age=ageText(axisMeasuredAt(measured,axis));
    return age || text('已测','Measured');
  }
  function measuredMetaText(measured){
    if (!measured) return '';
    return coverageKindText(measured) + ' · ' + coverageText(measured);
  }
  function compactMeasuredText(measured){
    var axes=coverageOf(measured),scores=measured&&measured.scores||{};
    var best=axes.filter(function(axis){return typeof scores[axis]==='number'&&Number.isFinite(scores[axis])&&scores[axis]>=0.8;}).sort(function(a,b){return scores[b]-scores[a];}).slice(0,2);
    return text('已测评','Tested')+' · '+(best.length?text('擅长：','Strong: ')+best.map(axisLabel).join(' / '):coverageKindText(measured));
  }

  function errorLabel(value){
    var labels = {
      auth: ['鉴权失败','Authentication failed'], 'rate-limit': ['触发限流','Rate limited'], timeout: ['请求超时','Timed out'],
      'unsupported-image': ['模型拒绝图片','Model rejected images'], 'visual-proof': ['测评凭证未核实','Benchmark proof inconclusive'], unavailable: ['模型暂不可用','Model unavailable'],
      protocol: ['测评协议暂不支持','Benchmark protocol unsupported'], infrastructure: ['测评组件异常','Benchmark infrastructure failed'],
      network: ['网络失败','Network failed'], cancelled: ['已取消','Cancelled'], provider: ['模型调用失败','Provider call failed']
    };
    var pair = labels[value && value.errorClass] || labels.provider; return zh() ? pair[0] : pair[1];
  }
  function renderBenchmarkView(selection, control, body){
    var candidate=findCandidate(body,selection);
    setData(control,'selection',selection.provider+'\\u0000'+selection.model);
    setData(control,'jobId',undefined);
    if(!candidate){
      setProgress(control,0,0);
      setData(control,'candidateKey',undefined);setData(control,'cloudCostWarning',undefined);
      var outsidePool=text('当前模型暂无综合测评数据，仍可验证识图','This selection is not in the Auto benchmark pool yet; Test vision can still verify the exact model');
      setStatus(control,text('暂无能力数据','No capability data'),outsidePool);
      setPrimary(control,text('测评','Benchmark'),'menu',false);return;
    }
    setData(control,'candidateKey',candidate.key||'');
    setData(control,'cloudCostWarning',candidate.cloudCostWarning===true?'1':'0');
    var job=latestJob(body,candidate.key,candidate.fingerprint);
    var activeBackground=presentationBackground(candidate);
    var liveProgress=job&&job.state==='running'?job:activeBackground&&activeBackground.state==='running'?activeBackground.running:undefined;
    setProgress(control,liveProgress&&liveProgress.completed,liveProgress&&liveProgress.total);
    if(job&&job.state==='running'){
      var current=job.currentIntent?axisLabel(job.currentIntent):'';
      var msg=text('正在测评 ','Benchmarking ')+Number(job.completed||0)+'/'+Number(job.total||0);
      if(current)msg+=' · '+current;if(Number(job.elapsedMs)>0)msg+=' · '+seconds(job.elapsedMs);
      setStatus(control,msg);setProgress(control,job.completed,job.total);setData(control,'jobId',job.id||'');setPrimary(control,text('停止','Stop'),'cancel',true);return;
    }
    if(job&&job.state==='queued'){
      setStatus(control,text('排队中 · 第','Queued · #')+Number(job.position||1)+text('位 · ',' · ')+modeText(job.mode));
      setData(control,'jobId',job.id||'');setPrimary(control,text('取消','Cancel'),'cancel',true);return;
    }
    var background=presentationBackground(candidate);
    if(!background){
      setStatus(control,text('能力状态暂不可用','Capability status unavailable'));
      setPrimary(control,text('测评','Benchmark'),'menu',candidate.benchmarkable===true);return;
    }
    if(background.state==='running'){
      var run=background.running||{};
      var backgroundAxis=run.axis?axisLabel(run.axis):'';
      var backgroundCompleted=Math.max(0,Number(run.completed||0));
      var backgroundTotal=Math.max(0,Number(run.total||0));
      var backgroundMsg=backgroundTotal>0
        ? text('正在测评 ','Benchmarking ')+backgroundCompleted+'/'+backgroundTotal
        : text('正在测评','Benchmarking');
      if(backgroundAxis)backgroundMsg+=' · '+backgroundAxis;
      if(Number(run.elapsedMs)>=0&&Number.isFinite(Number(run.elapsedMs)))backgroundMsg+=' · '+seconds(run.elapsedMs);
      backgroundMsg+=text(' · 后台自动',' · background');
      setStatus(control,backgroundMsg);setProgress(control,run.completed,run.total);
      setPrimary(control,text('测评中','Benchmarking'),'menu',candidate.benchmarkable===true,true);return;
    }
    if(background.state==='measured-text-only'){
      setStatus(control,text('实测仅文本 · 图片请求被模型拒绝 · 后台不再自动测','Measured text-only · image input rejected · background profiling stopped'));
      setPrimary(control,text('测评','Benchmark'),'menu',candidate.benchmarkable===true);return;
    }
    if(background.state==='deferred'||background.state==='stopped'){
      var deferred=background.deferred||{errorClass:background.reason||'provider',retryable:background.state==='deferred'};
      var deferredAxis=deferred.axis?axisLabel(deferred.axis):'';
      var deferredReason=errorLabel(deferred);
      var deferredMsg=background.state==='deferred'
        ? text('后台测评暂缓','Background benchmark deferred')+(deferredAxis?' · '+deferredAxis:'')+' · '+deferredReason+text(' · 稍后自动重试',' · will retry later')
        : text('后台测评停止','Background benchmark stopped')+(deferredAxis?' · '+deferredAxis:'')+' · '+deferredReason+text(' · 不再自动重试',' · no automatic retry');
      if(candidate.measured)deferredMsg=compactMeasuredText(candidate.measured)+' · '+deferredMsg;
      setStatus(control,deferredMsg,deferred.errorCode||deferredReason);
      setPrimary(control,text('测评','Benchmark'),'menu',candidate.benchmarkable===true);return;
    }
    if(job&&job.state==='failed'){
      var failed=errorLabel(job);
      setStatus(control,candidate.measured?compactMeasuredText(candidate.measured)+text(' · 最近：',' · Latest: ')+failed:failed,job.error||failed);
      setPrimary(control,candidate.measured?text('查看画像','View profile'):text('测评','Benchmark'),'menu',candidate.benchmarkable===true||!!candidate.measured);return;
    }
    if(background.state==='measured-waiting'){
      setStatus(control,compactMeasuredText(candidate.measured)+text(' · 等待后台补测',' · waiting for background profiling'),measuredMetaText(candidate.measured));
    }else if(background.state==='measured'){
      setStatus(control,compactMeasuredText(candidate.measured),measuredMetaText(candidate.measured));
    }else if(background.state==='paused'){
      setStatus(control,text('后台测评已暂停 · 当前任务结束后继续','Background profiling paused · resumes after current work'));
    }else if(background.state==='awaiting-verification'){
      setStatus(control,text('Host标记仅文本 · 等待实际后台测评验证','Host marks text-only · waiting for real background verification'));
    }else if(background.state==='waiting'){
      setStatus(control,text('等待后台测评 · 暂按设置顺序','Waiting for background benchmark · Auto keeps configured order for now'));
    }else if(background.state==='declared-text-only'){
      setStatus(control,text('Host标记仅文本 · 仅作提示；可用测试识图/测评实际验证','Host marks text-only · advisory only; Test vision / Benchmark can verify it'));
    }else if(background.state==='unavailable'){
      setStatus(control,text('暂不可测评','Benchmark unavailable'));
    }else if(background.state==='policy-excluded'){
      setStatus(control,text('尚未测评 · 当前后台模式不会自动测此模型','Not benchmarked · current background mode will not test this model'));
    }else{
      setStatus(control,text('尚未测评 · 暂按设置顺序','Not benchmarked · Auto keeps configured order for now'));
    }
    setPrimary(control,candidate.measured?text('查看画像','View profile'):text('测评','Benchmark'),'menu',candidate.benchmarkable===true||!!candidate.measured);
  }


  function benchmarkView(body,selection){var control={};renderBenchmarkView(selection,control,body);return control;}
  function matchesConfirmedCandidate(candidate,confirmed){
    return !!candidate&&!!confirmed&&candidate.benchmarkable===true&&candidate.key===confirmed.key&&candidate.provider===confirmed.provider&&candidate.model===confirmed.model&&candidate.fingerprint===confirmed.fingerprint&&candidate.cloudCostWarning===confirmed.cloudCostWarning&&candidate.imageCapability===confirmed.imageCapability;
  }

  function manualActive(body){return !!(body&&Array.isArray(body.jobs)&&body.jobs.some(function(job){return job&&(job.state==='queued'||job.state==='running');}));}
  function backgroundPending(body){
    if(!body||!Array.isArray(body.candidates))return false;
    for(var i=0;i<body.candidates.length;i+=1){
      var background=presentationBackground(body.candidates[i]);
      if(!background)continue;
      if(background.state==='running'||background.state==='waiting'||background.state==='paused'||background.state==='awaiting-verification'||background.state==='measured-waiting')return true;
      if(background.state==='deferred'&&background.deferred&&background.deferred.retryable===true)return true;
    }
    return false;
  }
  function backgroundRunning(body){
    if(!body||!Array.isArray(body.candidates))return false;
    return body.candidates.some(function(candidate){var background=presentationBackground(candidate);return !!background&&background.state==='running';});
  }
  function pollDelay(body){
    if(manualActive(body)||backgroundRunning(body))return 1000;
    if(backgroundPending(body))return 3000;
    return 0;
  }

  function failureMessage(body,status){
    var code=String(body&&body.code||'');
    var map={
      VISION_CHECK_BACKEND_REQUIRED:[text('请先选择供应商和模型','Select a provider and model first')],
      VISION_CHECK_BACKEND_STALE:[text('当前模型暂时无法直接调用，请确认供应商/模型仍可用后重试','This model is not currently callable; verify the provider/model and retry')],
      VISION_CHECK_TIMEOUT:[text('测试超时，已自动结束','Test timed out and was stopped')],
      VISION_CHECK_UNSUPPORTED_IMAGE:[text('实测仅文本 · 图片请求被模型拒绝','Measured text-only · the model rejected image input')],
      VISION_IMAGE_DELIVERY_UNAVAILABLE:[text('Host未声明图片输入，请在DSH模型设置中启用Image再测','Host declares text-only input; enable Image in DSH Models settings and retest')],
      VISION_CHECK_STALE_CONFIG:[text('测试期间模型配置已变化，请重新测试','Model input settings changed during the test; retest required')],
      VISION_LOCAL_ONLY_POLICY:[text('本地识图模式下不允许测试非本地后端','Local-only vision policy blocks testing nonlocal backends')],
      VISION_CHECK_INFRASTRUCTURE:[text('识图测试组件暂不可用','Vision check infrastructure is unavailable')],
      CAPABILITY_BENCHMARK_INFRASTRUCTURE:[text('识图测试组件暂不可用','Vision check infrastructure is unavailable')],
      CAPABILITY_BENCHMARK_VISUAL_PROOF_FAILED:[text('未能核实测试图验证码，不代表模型不支持识图','Test image proof was inconclusive; this does not establish lack of image support')]
    };
    if(map[code])return map[code][0];
    if(body&&body.errorClass==='auth')return text('鉴权失败，请检查供应商凭据后重试','Authentication failed; check provider credentials and retry');
    if(body&&body.errorClass==='rate-limit')return text('模型限流，请稍后重试','Model rate limited; retry later');
    if(body&&body.errorClass==='network')return text('连接失败，请检查网络或本地服务后重试','Connection failed; check the network or local service and retry');
    if(status===401||status===403)return text('测试请求被拒绝','Vision check request was rejected');
    if(status===429)return text('请求过于频繁，请稍后重试','Rate limited; try again later');
    return text('测试失败','Vision check failed');
  }

  async function capabilityRequest(path,method,payload,signal,timeoutMs){
    var controller=new AbortController(),abort=function(){controller.abort();};
    if(signal){if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});}
    var timer=setTimeout(abort,timeoutMs||8000);
    try{var response=await fetch('/_dsh/vision-router/'+path,{method:method||'GET',cache:'no-store',credentials:'same-origin',headers:{accept:'application/json',...(payload?{'content-type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{}),signal:controller.signal});var result=await response.json().catch(function(){return {};});if(!response.ok||result.ok!==true){var error=new Error(String(result.error||result.code||('HTTP '+response.status)));error.body=result;error.status=response.status;throw error;}return result;}finally{clearTimeout(timer);if(signal)signal.removeEventListener('abort',abort);}
  }
  function useBenchmarkStore(React,enabled,identity,subscribeReset,remote,services){
    var store=React.useMemo(function(){
      var state={},listeners=new Set();
      return {getSnapshot:function(){return state;},subscribe:function(listener){listeners.add(listener);return function(){listeners.delete(listener);};},publish:function(update){var next=update(state);if(next===state)return;state=next;listeners.forEach(function(listener){listener();});},refresh:function(){return Promise.resolve();}};
    },[]);
    React.useEffect(function(){
      if(!enabled||typeof fetch!=='function')return;
      var controller=new AbortController(),timer,inFlight,repeat=false,stops=[];
      function refresh(){
        if(controller.signal.aborted)return Promise.resolve();
        if(inFlight){repeat=true;return inFlight;}
        clearTimeout(timer);
        inFlight=capabilityRequest('capability-benchmark','GET',undefined,controller.signal,5000).then(function(body){
          if(!Array.isArray(body.candidates)||!Array.isArray(body.jobs))throw new Error('Invalid benchmark snapshot');
          if(controller.signal.aborted)return;
          store.publish(function(previous){return !previous.error&&same(previous.body,body)?previous:{body:prepareBenchmarkSnapshot(body)};});
          var delay=pollDelay(body);if(delay)timer=setTimeout(refresh,delay);
          return body;
        }).catch(function(error){if(!controller.signal.aborted){store.publish(function(previous){var message=String(error.message||error);return previous.error===message?previous:{body:previous.body,error:message};});timer=setTimeout(refresh,5000);}}).finally(function(){inFlight=undefined;if(repeat&&!controller.signal.aborted){repeat=false;void refresh();}});
        return inFlight;
      }
      store.refresh=refresh;
      if(typeof window!=='undefined'&&window.addEventListener){window.addEventListener('vision-router:capability-updated',refresh);window.addEventListener('focus',refresh);}
      try{if(typeof subscribeReset==='function')stops.push(subscribeReset(refresh));if(services&&typeof services.subscribeCatalogInvalidations==='function')stops.push(services.subscribeCatalogInvalidations(remote,refresh));}catch(_){}
      void refresh();
      return function(){controller.abort();clearTimeout(timer);if(store.refresh===refresh)store.refresh=function(){return Promise.resolve();};if(typeof window!=='undefined'&&window.removeEventListener){window.removeEventListener('vision-router:capability-updated',refresh);window.removeEventListener('focus',refresh);}stops.forEach(function(stop){if(typeof stop==='function')stop();});};
    },[enabled,identity,subscribeReset,remote]);
    return store;
  }

  function makeComponent(React,helpers){
    helpers=helpers&&typeof helpers==='object'?helpers:{};
    var commitPlan=typeof helpers.commitSettingsPlan==='function'?function(scope,plan,drafts){return helpers.commitSettingsPlan(scope,plan,drafts);}:function(scope,plan){return fallbackCommit(scope,plan);};
    var parseLocal=typeof helpers.parseLocalProviderDraft==='function'?helpers.parseLocalProviderDraft:function(value,defaults){var input=obj(value),temperature=typeof input.temperature==='number'&&Number.isFinite(input.temperature)?Math.min(2,Math.max(0,input.temperature)):undefined,topP=typeof input.top_p==='number'&&Number.isFinite(input.top_p)?Math.min(1,Math.max(0,input.top_p)):undefined,maxTokens=Number.isInteger(input.maxTokens)?Math.min(32768,Math.max(256,input.maxTokens)):defaults.maxTokens,reasoningEffort=['provider_default','none','low','medium','high','max'].includes(input.reasoningEffort)?input.reasoningEffort:defaults.reasoningEffort;return Object.assign({enabled:input.enabled===true,baseURL:typeof input.baseURL==='string'&&input.baseURL.trim()?input.baseURL.trim():defaults.baseURL,model:typeof input.model==='string'&&input.model.trim()?input.model.trim():defaults.model,format:input.format==='anthropic'?'anthropic':input.format==='lmstudio'?'lmstudio':'openai',maxTokens:maxTokens,reasoningEffort:reasoningEffort},defaults.autoWarmup===true&&typeof input.autoWarmup==='boolean'?{autoWarmup:input.autoWarmup}:{},temperature===undefined?{}:{temperature:temperature},topP===undefined?{}:{top_p:topP});};

      function BenchmarkCells({store,row,persisted,busy,onAction,onOpen}){
        var h=React.createElement,benchmarkData=React.useSyncExternalStore(store.subscribe,store.getSnapshot);
        var view=benchmarkView(benchmarkData.body,row),status=!persisted?tx('待保存','Pending Save'):benchmarkData.error?tx('测评服务暂不可用','Benchmark unavailable'):view.status;
        if(!benchmarkData.body&&!benchmarkData.error&&persisted)status=tx('读取能力状态…','Loading capability status…');
        var active=persisted&&view.action==='cancel';
        return [h('span',{key:'capability',title:view.detail||status,'data-vr-capability-status':'1'},status),h('button',{key:'benchmark',type:'button',className:'vr-btn vr-ia-model-test','data-vr-capability-primary':'1',disabled:busy||!row.provider||!row.model,onClick:function(){onOpen(row);}},active?tx('进度','Progress'):findCandidate(benchmarkData.body,row)&&findCandidate(benchmarkData.body,row).measured?tx('画像','Profile'):tx('测评','Test')),view.total>0?h('progress',{key:'progress','data-vr-capability-progress':'1',max:view.total,value:view.completed}):null];
      }

      function CapabilityRadar({measured}){
        var h=React.createElement,axes=['general','ocr','grounding','structured','document'],coverage=coverageOf(measured),scores=measured.scores||{};
        function point(i,r){var angle=i*2*Math.PI/axes.length-Math.PI/2;return [160+r*Math.cos(angle),108+r*Math.sin(angle)];}
        var measuredPoints=axes.flatMap(function(axis,i){return coverage.includes(axis)&&Number.isFinite(scores[axis])?[{axis:axis,position:point(i,73*Math.max(0,Math.min(1,scores[axis])))}]:[];});
        return h('div',null,h('svg',{viewBox:'0 0 320 224',role:'img','aria-label':tx('实测模型能力画像；具体分数见下方','Measured model capability profile; scores are listed below'),'data-vr-capability-radar':'1',style:{width:'100%',maxWidth:340,display:'block',margin:'6px auto'}},
          [0.25,0.5,0.75,1].map(function(scale){return h('polygon',{key:scale,points:axes.map(function(_,i){return point(i,73*scale).join(',');}).join(' '),fill:'none',stroke:'currentColor',strokeOpacity:.18});}),
          axes.map(function(axis,i){var edge=point(i,73),label=point(i,96);return h(React.Fragment,{key:axis},h('line',{x1:160,y1:108,x2:edge[0],y2:edge[1],stroke:'currentColor',strokeOpacity:.18}),h('text',{x:label[0],y:label[1]+4,textAnchor:'middle',fontSize:11,fill:'currentColor',fillOpacity:coverage.includes(axis)?1:.55},axisLabel(axis)));}),
          measuredPoints.length===axes.length?h('polygon',{points:measuredPoints.map(function(entry){return entry.position.join(',');}).join(' '),fill:'var(--dsw-alias-brand-primary, currentColor)',fillOpacity:.16,stroke:'var(--dsw-alias-brand-primary, currentColor)',strokeWidth:2,'data-vr-radar-polygon':'1'}):null,
          measuredPoints.map(function(entry){return h('circle',{key:entry.axis,cx:entry.position[0],cy:entry.position[1],r:3.5,fill:'var(--dsw-alias-brand-primary, currentColor)','data-vr-radar-axis':entry.axis});})),
          measuredPoints.length<axes.length?h('p',{className:'vr-hint'},tx('仅显示已测维度；未测不等于零分。','Only measured axes are shown; untested does not mean zero.')):null);
      }
      function uiGlyph(kind,size){
        var h=React.createElement;
        var paths={check:'m4 8 3 3 5-6',image:'M3 3h10v10H3z M5 11l2.5-3 2 2 1.5-1.5L13 11 M6 6h.01',chart:'M3 12V8 M8 12V4 M13 12V6',close:'m4 4 8 8m0-8-8 8',dots:'M4 8h.01M8 8h.01M12 8h.01',up:'m4 9 4-4 4 4 M8 5v8',down:'m4 7 4 4 4-4 M8 3v8',replace:'M3 5h10m-3-3 3 3-3 3 M13 11H3m3-3-3 3 3 3',remove:'M4 5h8m-7 0 1 9h4l1-9 M6 5V3h4v2',cloud:'M5 12h7a3 3 0 0 0 0-6 4 4 0 0 0-7-1A3.5 3.5 0 0 0 5 12',device:'M2 3h12v8H2z M6 14h4 M8 11v3',list:'M5 4h8M5 8h8M5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01'};
        return h('svg',{viewBox:'0 0 16 16',width:size||16,height:size||16,fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':'true',className:'vr-ui-glyph'},h('path',{d:paths[kind]||paths.image}));
      }
      function BenchmarkDialog({store,benchmarkModal,benchmarkOperation,modalRef,onClose,onNext,onAction,onConfirm,persisted,settingsIdentity}){
        var h=React.createElement,benchmarkData=React.useSyncExternalStore(store.subscribe,store.getSnapshot);
        var selection=benchmarkModal.selection,unsavedLocal=!persisted&&selection.provider==='vision-http'&&/^local-(?:ollama|lmstudio)\//.test(selection.model),current=findCandidate(benchmarkData.body,selection),confirmed=benchmarkModal.confirmed||current,added=benchmarkModal.added===true,remaining=arr(benchmarkModal.remaining),view=benchmarkView(benchmarkData.body,selection),measured=current&&current.measured,background=presentationBackground(current),textOnly=background&&background.state==='measured-text-only';
        // Exact results (including rejections) belong to the tested deployment, not its display name.
        if(benchmarkOperation.identity&&benchmarkOperation.identity!==selection.provider+'/'+selection.model)benchmarkOperation={};
        if(benchmarkOperation.kind==='exact'&&(benchmarkOperation.settingsIdentity!==settingsIdentity||(!benchmarkOperation.busy&&(benchmarkOperation.exactFingerprint||current&&current.fingerprint)&&(!current||current.fingerprint!==benchmarkOperation.exactFingerprint))))benchmarkOperation={};
        if(benchmarkOperation.benchmarkFingerprint&&(!current||current.fingerprint!==benchmarkOperation.benchmarkFingerprint))benchmarkOperation={};
        var scoreRows=measured&&SCORE_ORDER.map(function(axis){var covered=coverageOf(measured).includes(axis)&&Number.isFinite(measured.scores&&measured.scores[axis]);return h('tr',{key:axis},h('td',null,axisLabel(axis)),h('td',null,covered?Math.round(measured.scores[axis]*100):tx('未测','Not tested')),h('td',null,covered?seconds(measured.benchmarkMedianLatencyMs&&measured.benchmarkMedianLatencyMs[axis]):'—'),h('td',null,covered?axisStateText(measured,axis):'—'));});
        var diag=measured&&measured.groundingDiagnostic,job=current&&latestJob(benchmarkData.body,current.key,current.fingerprint),proofFailed=job&&job.state==='failed'&&job.errorClass==='visual-proof';
        var submittedJob=benchmarkOperation.queuedId&&arr(benchmarkData.body&&benchmarkData.body.jobs).find(function(entry){return entry&&entry.id===benchmarkOperation.queuedId&&current&&entry.key===current.key&&entry.fingerprint===current.fingerprint;}),waitingForJob=!!benchmarkOperation.queuedId&&!submittedJob&&!benchmarkData.error&&benchmarkOperation.checkingSubmission===true,activeJob=job&&(job.state==='queued'||job.state==='running'),working=!!(activeJob||waitingForJob),finished=!!(benchmarkOperation.verified||(submittedJob||job)&&((submittedJob||job).state==='completed'));
        if(submittedJob&&!activeJob){job=submittedJob;proofFailed=job.state==='failed'&&job.errorClass==='visual-proof';}
        return h('dialog',{ref:modalRef,'data-vr-capability-modal':'1','data-vr-after-add':added?'1':undefined,className:'vr-ia-model-picker vr-owned-benchmark-dialog','aria-label':tx('模型能力测评','Model capability test'),onCancel:function(event){event.preventDefault();event.stopPropagation();onClose();}},
          h('div',{className:'vr-ia-picker-head'},h('div',null,h('h3',null,added?tx('模型已添加','Model added'):tx('模型能力测评','Model capability test')),h('p',{className:'vr-hint'},selection.provider+' / '+selection.model)),h('button',{type:'button',className:'vr-owned-dialog-close','aria-label':tx('关闭','Close'),onClick:onClose},h('svg',{viewBox:'0 0 16 16',width:16,height:16,fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round','aria-hidden':'true'},h('path',{d:'m4 4 8 8m0-8-8 8'})))),
          
          h('div',{className:'vr-owned-benchmark-state',role:'status','data-state':benchmarkOperation.error?'error':benchmarkOperation.verified?'verified':proofFailed?'unknown':textOnly?'rejected':working||benchmarkOperation.busy?'running':'neutral'},benchmarkOperation.verified?uiGlyph('check',14):h('span',{className:'vr-owned-status-dot','data-state':proofFailed?'unknown':textOnly?'rejected':'neutral'}),h('span',null,benchmarkOperation.error?tx('本次操作未完成','Operation unsuccessful'):waitingForJob?tx('测评已提交','Benchmark submitted'):benchmarkOperation.verified?benchmarkOperation.message||tx('已确认支持识图','Image input verified'):benchmarkOperation.busy?tx('正在测试…','Testing…'):!benchmarkData.body&&!benchmarkData.error?tx('正在读取测评状态…','Loading test status…'):view.status||tx('未测评','Not tested'))),
          working?h('div',{className:'vr-owned-benchmark-running'},view.total>0?h('progress',{max:view.total,value:view.completed,'aria-label':tx('测评进度','Benchmark progress')}):null,h('p',{className:'vr-hint'},tx('测评在后台继续，关闭此窗口不会停止任务。','The benchmark continues in the background when this window closes.')),activeJob?h('button',{type:'button',className:'vr-owned-text-action',disabled:!!benchmarkOperation.busy,onClick:function(){void onAction('cancel',selection,undefined,job.id);}},tx('取消测评','Cancel benchmark')):null):null,
          proofFailed?h('p',{className:'vr-hint'},tx('上次完整测评未能核实随机图像验证码。可能是输出格式或识别问题，并非模型拒绝图片；可先单独测试识图。','The previous benchmark could not verify its random image code. This may be an output-format or recognition problem, not an image rejection. Run a quick check first.')):null,
          textOnly?h('p',{className:'vr-hint'},tx('实测拒绝图片，后台不再自动测；可主动重新验证。','Measured image rejection; automatic profiling stopped. Explicit retest is available.')):null,
          measured&&!textOnly?h('section',null,h('strong',null,coverageKindText(measured)+' · '+coverageText(measured)),h(CapabilityRadar,{measured:measured}),h('table',{className:'vr-owned-capability-table'},h('thead',null,h('tr',null,[tx('能力','Capability'),tx('分数','Score'),tx('测评耗时','Benchmark latency'),tx('测评时间','Measured')].map(function(label){return h('th',{key:label},label);}))),h('tbody',null,scoreRows)),h('p',{className:'vr-hint'},tx('未测不等于零分；测评耗时为历史观测，不用于速度或综合排序。','Untested does not mean zero; historical benchmark latency is not used for speed or balanced routing.')),diag?h('details',null,h('summary',{className:'vr-settings-disclosure'},tx('定位开发者信息','Grounding developer details')),h('pre',{className:'vr-ia-code'},JSON.stringify(diag,null,2))):null):null,
          h('div',{className:'vr-owned-benchmark-row'},uiGlyph('image',20),h('div',{className:'vr-ia-grow'},h('span',{className:'vr-owned-benchmark-label'},tx('验证识图','Verify image input')),h('p',{className:'vr-hint'},tx('1 次请求 · 不计入能力分数','1 request · no profile scores'))),h('button',{type:'button',className:'vr-btn'+(!benchmarkOperation.verified&&!measured?' vr-btn-save':''),'data-vr-exact-check-button':'1',disabled:!localPage()||!!benchmarkOperation.busy||working||unsavedLocal||(added&&!persisted),onClick:function(){void onAction('exact',selection);}},benchmarkOperation.error&&benchmarkOperation.kind==='exact'?tx('重新验证','Retry verification'):benchmarkOperation.verified?tx('重新验证','Verify again'):tx('测试识图','Test vision'))),
          localPage()?null:h('p',{className:'vr-hint'},tx('测试仅可在 DSH 本机执行。','Tests can only run on the DSH Host.')),
          !working?h('div',{className:'vr-owned-benchmark-row'},uiGlyph('chart',20),h('div',{className:'vr-ia-grow'},h('span',{className:'vr-owned-benchmark-label'},tx('综合能力测评','Capability profile')),h('p',{className:'vr-hint'},tx('约 6 次请求 · 可后台运行','About 6 requests · runs in background'))),h('button',{type:'button',className:'vr-btn'+(benchmarkOperation.verified||measured?' vr-btn-save':''),'data-modal-action':'full',disabled:!localPage()||!persisted||!!benchmarkOperation.busy||!!benchmarkData.error||(!!benchmarkOperation.queuedId&&!submittedJob)||!matchesConfirmedCandidate(current,confirmed),onClick:function(){void onAction('full',selection,confirmed);}},measured?tx('重新测评','Retest'):tx('开始能力测评','Start capability test')),current&&current.benchmarkable===true&&!matchesConfirmedCandidate(current,confirmed)?h('button',{type:'button',className:'vr-btn',onClick:function(){onConfirm(Object.assign({},benchmarkModal,{selection:selection,confirmed:current}));}},tx('重新确认','Confirm updated model')):null):null,
          job&&job.state==='failed'?h('details',{className:'vr-owned-benchmark-detail'},h('summary',{className:'vr-settings-disclosure'},tx('上次测评详情','Last benchmark details')),h('p',{className:'vr-hint'},[job.failedIntent?axisLabel(job.failedIntent):'',job.failedFixture||'',job.errorCode||''].filter(Boolean).join(' · ')),job.error?h('p',{className:'vr-hint'},job.error):null):null,
          persisted&&!current&&(benchmarkData.error||benchmarkData.body)?h('p',{className:'vr-hint'},benchmarkData.error?tx('暂时无法读取测评信息。','Benchmark information is unavailable.'):tx('暂不可综合测评，可验证识图。','Profile unavailable; image input can still be tested.')):persisted&&current&&current.benchmarkable!==true?h('p',{className:'vr-hint'},tx('该模型暂不可进行完整测评，可先测试识图。','Full profiling is unavailable for this model. You can still verify image input.')):null,
          !persisted?h('p',{className:'vr-hint'},unsavedLocal?tx('请先保存本地连接设置，再测试或测评；否则会使用旧连接。','Save the local connection before testing or profiling; otherwise the previous connection would be used.'):tx('请先保存模型配置，再开始完整能力测评。','Save the model configuration before starting a full benchmark.')):null,
          benchmarkOperation.message&&!benchmarkOperation.verified&&!benchmarkOperation.busy&&(!benchmarkOperation.queuedId||waitingForJob||!submittedJob)?h('div',{className:'vr-owned-benchmark-result'},h('p',{role:benchmarkOperation.error?'alert':'status',className:benchmarkOperation.error?'vr-failed':'vr-hint','data-vr-exact-check-status':'1'},benchmarkOperation.queuedId&&!submittedJob&&!waitingForJob?tx('测评已提交，但暂时无法确认任务状态。请重新打开测评查看。','Benchmark submitted, but its status is unconfirmed. Reopen to check.'):benchmarkOperation.message),benchmarkOperation.detail?h('details',{className:'vr-owned-benchmark-detail'},h('summary',{className:'vr-settings-disclosure'},tx('本次自检详情','Quick check details')),h('p',{className:'vr-hint'},benchmarkOperation.detail)):null):null,
          h('p',{className:'vr-hint vr-owned-test-disclosure'},tx('使用生成的测试图片；云端请求可能产生费用。','Generated test images; cloud requests may incur fees.')),
          (added||working||finished)?h('div',{className:'vr-owned-add-footer'},remaining.length?h('span',{className:'vr-hint'},tx('还有 ','Remaining: ')+remaining.length+tx(' 个新模型',' new models')):null,h('button',{type:'button',className:'vr-btn','data-vr-benchmark-later':'1',disabled:!!benchmarkOperation.busy,onClick:onNext},remaining.length?(finished?tx('下一个模型','Next model'):tx('跳过此模型','Skip this model')):working?tx('后台继续','Continue in background'):finished?tx('完成','Done'):tx('稍后测评','Test later')),remaining.length?h('button',{type:'button',className:'vr-owned-text-action vr-owned-muted-action','data-vr-benchmark-later-all':'1',onClick:onClose},tx('全部稍后','Skip all')):null):null);
      }

      function RoutingRuntime({store}){
        var state=React.useSyncExternalStore(store.subscribe,store.getSnapshot),runtime=state.body&&state.body.background;
        return React.createElement('p',{className:'vr-hint',role:'status'},runtime&&runtime.running?tx('后台补测中：','Background profiling: ')+String(runtime.running.key||'')+' · '+axisLabel(runtime.running.axis):runtime&&runtime.paused?tx('后台补测已暂停','Background profiling paused'):state.error?tx('后台测评状态暂不可用','Background profiling status unavailable'):tx('后台补测已授权，等待空闲。','Background profiling authorized; waiting for idle.'));
      }

    return function VisionRouterSettingsIA(props){
      var scope=props&&props.scope,locale=props&&props.locale;
      // Settings is memoized; follow the Host locale store even when its parent
      // keeps the same injected props across a language change.
      var localeSubscribe=React.useMemo(function(){return locale&&typeof locale.subscribe==='function'?locale.subscribe.bind(locale):function(){return function(){};};},[locale]);
      var localeSnapshot=React.useMemo(function(){return locale&&typeof locale.getSnapshot==='function'?locale.getSnapshot.bind(locale):function(){return undefined;};},[locale]);
      React.useSyncExternalStore(localeSubscribe,localeSnapshot);
      var subscribe=React.useMemo(function(){return scope&&typeof scope.subscribe==='function'?scope.subscribe.bind(scope):function(){return function(){};};},[scope]);
      var getSnapshot=React.useMemo(function(){return scope&&typeof scope.getSnapshot==='function'?scope.getSnapshot.bind(scope):function(){return undefined;};},[scope]);
      var snapshot=React.useSyncExternalStore(subscribe,getSnapshot);
      var cardsPair=React.useState({strategy:true}),cardsOpen=cardsPair[0],setCardsOpen=cardsPair[1];
      var pickerRestoreFocus=React.useRef(true),modelPickerRef=React.useRef(null),addModelRef=React.useRef(null),localEditorRef=React.useRef(null),localEditorDraftRef=React.useRef(null);
      var dataCardsOpen=!!(cardsOpen.general||cardsOpen.advanced||cardsOpen.diagnostics||cardsOpen.picker);
      React.useEffect(function(){
        if(!cardsOpen.picker||typeof document==='undefined')return;
        pickerRestoreFocus.current=true;
        var dialog=modelPickerRef.current;
        if(!dialog)return;
        var previous=document.activeElement;
        var stopHostEscape=function(event){
          if(event&&event.key==='Escape'){
            // Prevent the Host's outer Settings dialog from seeing Escape,
            // then route cancellation through the picker's own React action.
            event.preventDefault();
            event.stopPropagation();
            if(typeof event.stopImmediatePropagation==='function')event.stopImmediatePropagation();
            var cancel=dialog.querySelector('[data-vr-picker-cancel]');
            if(cancel)cancel.click();
          }
        };
        if(!openSettingsModal(dialog)){
          homeActions().closePicker(true);reportModalFailure(dialog,previous);return;
        }
        clearModalFailure();
        dialog.addEventListener('keydown',stopHostEscape);
        try{var search=dialog.querySelector('[data-vr-model-search]');if(search)search.focus();}catch(_){}
        return function(){
          try{dialog.removeEventListener('keydown',stopHostEscape);}catch(_){}
          try{if(dialog.open&&typeof dialog.close==='function')dialog.close();}catch(_){}
          var shouldRestore=pickerRestoreFocus.current!==false;
          pickerRestoreFocus.current=true;
          if(!shouldRestore)return;
          // React may replace the trigger during the same commit. Restore focus
          // on the next frame to a visible live trigger, not a detached/hidden node.
          var restore=function(){
            try{
              var target=previous&&previous.isConnected&&!previous.disabled&&previous.getClientRects().length>0?previous:addModelRef.current;
              if(target&&target.isConnected&&typeof target.focus==='function'&&!modalRef.current?.open)target.focus({preventScroll:true});
            }catch(_){}
          };
          if(typeof requestAnimationFrame==='function')requestAnimationFrame(restore);
          else setTimeout(restore,0);
        };
      },[cardsOpen.picker]);
      React.useEffect(function(){
        if(!cardsOpen.localModels||typeof document==='undefined')return;
        var node=localEditorRef.current;if(!node)return;
        if(!localEditorDraftRef.current)localEditorDraftRef.current=Object.assign({},drafts);
        var previous=document.activeElement;
        function close(){if(!modelSaveRef.current)closeLocalEditor(false);}
        function escape(event){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(typeof event.stopImmediatePropagation==='function')event.stopImmediatePropagation();close();}}
        if(!openSettingsModal(node)){close();reportModalFailure(node,previous);return;}
        clearModalFailure();
        node.addEventListener('keydown',escape);
        return function(){node.removeEventListener('keydown',escape);try{if(node.open&&typeof node.close==='function')node.close();}catch(_){}var target=previous&&previous.isConnected&&previous.getClientRects().length?previous:addModelRef.current;if(target&&target.isConnected&&typeof target.focus==='function'&&!modalRef.current?.open)target.focus({preventScroll:true});};
      },[cardsOpen.localModels]);
      React.useEffect(function(){
        var active=false,eventName='dsh-vision-router:vision-settings-guide';
        function syncGuide(){
          try{
            var next=typeof helpers.readVisionGuideStep==='function'&&helpers.readVisionGuideStep()==='step2';
            if(next===active)return;
            active=next;
            if(!next){setCardsOpen(function(previous){return Object.assign({},previous);});return;}
            var service=typeof helpers.takeVisionGuideService==='function'?helpers.takeVisionGuideService():0;
            var mode=typeof helpers.takeVisionGuideMode==='function'?helpers.takeVisionGuideMode():undefined;
            if(typeof mode==='boolean')setValue('structuredVisionBootstrap',mode);
            setCardsOpen(function(previous){return Object.assign({},previous,{general:true,picker:service===1,pickerIndex:undefined,localModels:service===2,localKey:undefined,localAdding:service===2});});
          }catch(_){}
        }
        if(typeof window!=='undefined'&&typeof window.addEventListener==='function')window.addEventListener(eventName,syncGuide);
        syncGuide();
        return function(){if(typeof window!=='undefined'&&typeof window.removeEventListener==='function')window.removeEventListener(eventName,syncGuide);};
      },[]);
      var draftsPair=React.useState({}),drafts=draftsPair[0],setDrafts=draftsPair[1];
      var chainPair=React.useState(undefined),chainDraft=chainPair[0],setChainDraft=chainPair[1];
      var wrapperPair=React.useState(undefined),wrapperDraft=wrapperPair[0],setWrapperDraft=wrapperPair[1];
      var guidancePair=React.useState(undefined),guidanceDraft=guidancePair[0],setGuidanceDraft=guidancePair[1];
      var savePair=React.useState({status:'idle'}),saveState=savePair[0],setSaveState=savePair[1];
      React.useEffect(function(){if(saveState.status!=='saved')return;var timer=setTimeout(function(){setSaveState(function(previous){return previous===saveState?{status:'idle'}:previous;});},2400);return function(){clearTimeout(timer);};},[saveState]);
      var catalogPair=React.useState({status:'idle',groups:[],failures:[]}),catalog=catalogPair[0],setCatalog=catalogPair[1];
      var openPair=React.useState({ollama:false,lmstudio:false,developer:false}),open=openPair[0],setOpen=openPair[1];
      var capsPair=React.useState({status:'idle',capabilities:{},builtinFallback:[],anonymousRpmPerModel:2}),caps=capsPair[0],setCaps=capsPair[1];
      var testPair=React.useState({status:'idle'}),testState=testPair[0],setTestState=testPair[1];
      var updatePair=React.useState({status:'idle'}),updateState=updatePair[0],setUpdateState=updatePair[1];
      var selfUpdatePair=React.useState({status:'idle'}),selfUpdateState=selfUpdatePair[0],setSelfUpdateState=selfUpdatePair[1];
      var actionPair=React.useState({status:'idle'}),actionState=actionPair[0],setActionState=actionPair[1];
      var ocrPair=React.useState({status:'idle'}),ocrState=ocrPair[0],setOcrState=ocrPair[1];
      var ocrEpoch=React.useRef(0);
      var ocrFilePair=React.useState(undefined),ocrFile=ocrFilePair[0],setOcrFile=ocrFilePair[1];
      var modelSearchPair=React.useState(''),modelSearch=modelSearchPair[0],setModelSearch=modelSearchPair[1];
      var pickPair=React.useState(),picked=pickPair[0],setPicked=pickPair[1],modelSaveRef=React.useRef(false);
      var manualModelPair=React.useState(undefined),modelNavigationHint=manualModelPair[0],setModelNavigationHint=manualModelPair[1];
      var catalogGen=React.useRef?React.useRef(0):{current:0};
      var capsGen=React.useRef?React.useRef(0):{current:0};
      var h=React.createElement;
      var modalPair=React.useState(undefined),benchmarkModal=modalPair[0],setBenchmarkModal=modalPair[1];
      var operationPair=React.useState({}),benchmarkOperation=operationPair[0],setBenchmarkOperation=operationPair[1];
      var modalRef=React.useRef(null),operationRef=React.useRef(null);
      var snapshotValue=snapshot&&snapshot.value||{};
      // A connection result describes one committed route and one UI lifetime.
      // Keep an owner object (not just a string key) so A→B→A cannot revive
      // an earlier result or admit a late completion from the first A.
      var testConnectionIdentity=JSON.stringify([snapshot&&snapshot.status,localPage(),!!cardsOpen.diagnostics,snapshotValue.providers,snapshotValue.provider,snapshotValue.model,snapshotValue.fallbacks,snapshotValue.httpProviders,snapshotValue.localOllama,snapshotValue.localLmStudio,snapshotValue.freeFallback,snapshotValue.freeCloudFirst,snapshotValue.localOnlyVision,snapshotValue.proxy,snapshotValue.proxyHosts,snapshotValue.extraVisionModels,snapshotValue.stealth]);
      var testOwnerRef=React.useRef(null);
      if(!testOwnerRef.current||testOwnerRef.current.identity!==testConnectionIdentity)testOwnerRef.current={identity:testConnectionIdentity,serial:0,controller:null};
      var testOwner=testOwnerRef.current;
      if(testState.owner!==undefined&&(testState.owner!==testOwner||testState.generation!==testOwner.serial))testState={status:'idle'};
      React.useEffect(function(){return function(){testOwner.serial++;if(testOwner.controller)testOwner.controller.abort();testOwner.controller=null;};},[testOwner]);
      var benchmarkIdentity=JSON.stringify([snapshotValue.providers,snapshotValue.localOllama,snapshotValue.localLmStudio,snapshotValue.routingMode,snapshotValue.backgroundBenchmarking,snapshotValue.localOnlyVision]);
      var hasBenchmarkModels=splitChain(snapshotValue.providers).users.some(function(row){return row.provider&&row.model;})||snapshotValue.localOllama&&snapshotValue.localOllama.enabled===true||snapshotValue.localLmStudio&&snapshotValue.localLmStudio.enabled===true;
      var benchmarkStore=useBenchmarkStore(React,!!(snapshot&&snapshot.status==='ready'&&(hasBenchmarkModels||cardsOpen.general||benchmarkModal)),benchmarkIdentity,props&&props.subscribeConnectionReset,props&&props.remote,helpers);
      React.useEffect(function(){return function(){cancelBenchmarkOperation();};},[]);
      React.useEffect(function(){
        var subscribeReset=props&&props.subscribeConnectionReset;
        if(typeof subscribeReset!=='function')return;
        var stop;try{stop=subscribeReset(function(){resetConnectionTest();cancelBenchmarkOperation();setBenchmarkOperation({});});}catch(_){}
        return function(){if(typeof stop==='function')stop();};
      },[props&&props.subscribeConnectionReset]);
      React.useEffect(function(){
        return function(){var previous=operationRef.current;if(previous&&previous.exactSettingsIdentity===benchmarkIdentity){cancelBenchmarkOperation();setBenchmarkOperation(function(state){return state.kind==='exact'&&state.settingsIdentity===benchmarkIdentity?{}:state;});}};
      },[benchmarkIdentity]);
      React.useEffect(function(){
        if(!benchmarkModal)return;var node=modalRef.current;if(!node)return;
        var previous=document.activeElement;
        function escape(event){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(typeof event.stopImmediatePropagation==='function')event.stopImmediatePropagation();closeBenchmark();}}
        if(!openSettingsModal(node)){closeBenchmark();reportModalFailure(node,previous);return;}
        clearModalFailure();
        node.addEventListener('keydown',escape);
        return function(){node.removeEventListener('keydown',escape);try{if(node.open&&typeof node.close==='function')node.close();}catch(_){}var target=previous&&previous.isConnected&&previous.getClientRects().length?previous:addModelRef.current;if(target&&target.isConnected&&typeof target.focus==='function')target.focus({preventScroll:true});};
      },[!!benchmarkModal]);
      // Preserve catalog identity across equivalent background snapshots.
      // Live discovery progress is not a reason to repaint every Settings row.
      function publishCatalog(next){
        setCatalog(function(previous){
          var stable=Object.assign({},next,{groups:same(previous.groups,next.groups)?previous.groups:next.groups,failures:same(previous.failures,next.failures)?previous.failures:next.failures});
          return previous.status===stable.status&&previous.groups===stable.groups&&previous.failures===stable.failures&&previous.error===stable.error?previous:stable;
        });
      }
      function publishCaps(next){
        setCaps(function(previous){
          var stable=Object.assign({},next,{capabilities:same(previous.capabilities,next.capabilities)?previous.capabilities:next.capabilities,builtinFallback:same(previous.builtinFallback,next.builtinFallback)?previous.builtinFallback:next.builtinFallback});
          return previous.status===stable.status&&previous.capabilities===stable.capabilities&&previous.builtinFallback===stable.builtinFallback&&previous.anonymousRpmPerModel===stable.anonymousRpmPerModel&&previous.error===stable.error?previous:stable;
        });
      }
      function loadCatalog(silent){
        var generation=++catalogGen.current;
        if(!silent)setCatalog(function(previous){return previous.status==='loading'?previous:{status:'loading',groups:previous.groups||[],failures:previous.failures||[]};});
        try{
          var connection=props&&typeof props.getConnection==='function'?props.getConnection():undefined;
          var models=connection&&connection.api&&connection.api.llm&&connection.api.llm.models;
          if(!props.catalogOwner&&typeof models!=='function'){if(generation===catalogGen.current)publishCatalog({status:'error',groups:[],failures:[],error:tx('连接服务不可用','Connection service unavailable')});return Promise.resolve();}
          return Promise.resolve(props.catalogOwner?props.catalogOwner.read(connection):models.call(connection.api.llm,{})).then(function(body){if(generation!==catalogGen.current)return;var value=typeof helpers.unwrapModelsResult==='function'?helpers.unwrapModelsResult(body,props.t||function(){return tx('模型目录加载失败','Model catalog failed');}):rpcValue(body);var groups=value&&Array.isArray(value.groups)?value.groups:[],failures=value&&Array.isArray(value.failures)?value.failures:[];publishCatalog({status:groups.length?'ready':failures.length?'error':'ready',groups:groups,failures:failures,error:groups.length||!failures.length?undefined:tx('模型目录加载失败','Model catalog failed')});}).catch(function(error){if(generation===catalogGen.current)publishCatalog({status:'error',groups:[],failures:[],error:error&&error.message?error.message:String(error)});});
        }catch(error){if(generation===catalogGen.current)publishCatalog({status:'error',groups:[],failures:[],error:error&&error.message?error.message:String(error)});return Promise.resolve();}
      }
      function loadCapabilities(silent){
        if(typeof fetch!=='function')return Promise.resolve();var generation=++capsGen.current;if(!silent)setCaps(function(previous){return {status:'loading',capabilities:previous&&previous.capabilities?previous.capabilities:{},builtinFallback:previous&&previous.builtinFallback?previous.builtinFallback:[],anonymousRpmPerModel:previous&&previous.anonymousRpmPerModel||2};});
        return fetch('/_dsh/vision-router/model-capabilities',{cache:'no-store'}).then(function(response){return response.json().catch(function(){return undefined;}).then(function(body){if(!response.ok)throw new Error(body&&body.error?body.error:'HTTP '+response.status);if(!body||typeof body!=='object'||Array.isArray(body)||!body.capabilities||typeof body.capabilities!=='object'||Array.isArray(body.capabilities)||!Array.isArray(body.builtinFallback)||!Number.isFinite(body.anonymousRpmPerModel)||body.anonymousRpmPerModel<0)throw new Error('Invalid capability metadata response');return body;});}).then(function(body){if(generation!==capsGen.current)return;publishCaps({status:'ready',capabilities:body.capabilities,builtinFallback:body.builtinFallback,anonymousRpmPerModel:body.anonymousRpmPerModel});},function(error){if(generation===capsGen.current)publishCaps({status:'error',capabilities:{},builtinFallback:[],anonymousRpmPerModel:2,error:error&&error.message?error.message:String(error)});});
      }
      function invalidateCatalog(){void loadCatalog();void loadCapabilities(false);}
      React.useEffect(function(){
        if(!dataCardsOpen)return function(){};
        var disposed=false,stops=[];
        function refresh(){if(!disposed){resetConnectionTest();invalidateCatalog();}}
        function refreshLive(){if(!disposed){void loadCatalog(true);void loadCapabilities(true);}}
        void loadCatalog();
        void loadCapabilities(false);
        try{
          if(props&&props.catalogOwner)stops.push(props.catalogOwner.subscribe(refreshLive));
          if(props.catalogOwner&&typeof props.catalogOwner.subscribeInvalidations==='function')stops.push(props.catalogOwner.subscribeInvalidations(refresh));
          else if(typeof helpers.subscribeCatalogInvalidations==='function')stops.push(helpers.subscribeCatalogInvalidations(props&&props.remote,refresh));
          else if(props&&props.remote&&typeof props.remote.$on==='function'){
            stops.push(props.remote.$on('llm/adapters-updated',refresh));
            stops.push(props.remote.$on('settings/document-updated',refresh));
            stops.push(props.remote.$on('credentials/updated',refresh));
          }
        }catch(_){}
        try{if(props&&typeof props.subscribeConnectionReset==='function')stops.push(props.subscribeConnectionReset(refresh));}catch(_){}
        return function(){
          disposed=true;
          catalogGen.current+=1;
          capsGen.current+=1;
          stops.forEach(function(stop){try{if(typeof stop==='function')stop();}catch(_){}});
        };
      },[dataCardsOpen,props&&props.getConnection,props&&props.remote,props&&props.subscribeConnectionReset,props&&props.catalogOwner]);

      function refreshOptionalOcr(silent,actionError){
        if(!localPage()||typeof fetch!=='function')return Promise.resolve();
        var epoch=++ocrEpoch.current;
        if(!silent)setOcrState(function(previous){return {status:'loading',value:previous.value,error:actionError};});
        return fetch('/_dsh/vision-router/local-ocr',{cache:'no-store'}).then(function(response){
          return response.json().then(function(body){if(!response.ok||!body||body.ok!==true)throw Error(body&&body.error?body.error:'HTTP '+response.status);return body;});
        }).then(function(value){if(epoch===ocrEpoch.current)setOcrState({status:'ready',value:value,error:actionError});},function(error){if(epoch===ocrEpoch.current)setOcrState({status:'error',error:actionError||String(error&&error.message||error)});});
      }
      React.useEffect(function(){if(localPage())void refreshOptionalOcr();},[]);
      // Poll only the read-only progress view; never repeat mutation or rehash
      // installed assets per tick. A running initiating mount owns its POST.
      var ocrHostBusy=ocrState.status==='running'||ocrState.status==='ready'&&ocrState.value&&ocrState.value.busy===true;
      React.useEffect(function(){
        if(!localPage()||!ocrHostBusy||typeof fetch!=='function')return;
        var disposed=false,timer,controller,deadline,epoch=ocrEpoch.current;
        function schedule(){if(!disposed&&epoch===ocrEpoch.current)timer=setTimeout(poll,1000);}
        function poll(){
          controller=new AbortController();
          deadline=setTimeout(function(){controller.abort();},5000);
          fetch('/_dsh/vision-router/local-ocr?progress=1',{cache:'no-store',signal:controller.signal}).then(function(response){return response.json().then(function(body){if(!response.ok||body&&body.ok!==true||!body)throw Error('progress unavailable');return body;});}).then(function(body){
            clearTimeout(deadline);
            if(disposed||epoch!==ocrEpoch.current)return;
            if(!body.busy&&ocrState.status!=='running'){void refreshOptionalOcr(true,ocrState.error);return;}
            setOcrState(function(previous){
              if(epoch!==ocrEpoch.current||previous.status!=='running'&&!(previous.status==='ready'&&previous.value&&previous.value.busy))return previous;
              return Object.assign({},previous,{value:Object.assign({},previous.value,{progress:body.progress||null})});
            });
            schedule();
          },function(){
            clearTimeout(deadline);
            if(disposed||epoch!==ocrEpoch.current)return;
            setOcrState(function(previous){return epoch===ocrEpoch.current&&previous.value&&previous.value.progress?Object.assign({},previous,{value:Object.assign({},previous.value,{progress:null})}):previous;});
            schedule();
          });
        }
        schedule();return function(){disposed=true;clearTimeout(timer);clearTimeout(deadline);if(controller)controller.abort();};
      },[ocrHostBusy,ocrState.status]);
      function runOptionalOcr(engine,action){
        var value=ocrState.value;
        if(!localPage()||!value||!value.token||value.busy===true||ocrState.status!=='ready'||typeof fetch!=='function')return Promise.resolve();
        if(engine==='ppocrv6'&&action==='install'&&!ocrFile)return Promise.resolve();
        if(action==='download'&&(engine!=='ppocrv6'||!value.ppocrv6||value.ppocrv6.canDownload!==true))return Promise.resolve();
        if(action==='uninstall'){
          try{if(typeof window.confirm!=='function')throw Error('confirmation unavailable');if(window.confirm(tx('卸载此插件管理的 '+(engine==='ppocrv6'?'PP-OCRv6':'Tesseract')+' 文件？不会卸载系统其他软件。','Remove plugin-managed '+(engine==='ppocrv6'?'PP-OCRv6':'Tesseract')+' files? System-wide packages will be untouched.'))!==true)return Promise.resolve();}catch(_){setOcrState({status:'ready',value:value,error:tx('无法显示卸载确认，未发起卸载。请重试或在本机 DSH 打开设置。','Could not display removal confirmation; no removal was requested. Retry or open Settings in local DSH.')});return Promise.resolve();}
        }
        ocrEpoch.current++;
        setOcrState({status:'running',value:Object.assign({},value,{progress:null})});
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
        }).then(function(){ocrEpoch.current++;if(action==='install')setOcrFile(undefined);return refreshOptionalOcr();},function(error){
          ocrEpoch.current++;return refreshOptionalOcr(false,String(error&&error.message||error));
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
        var ppMore=pp.supported?h('details',{className:'vr-ia-ocr-more','data-vr-ocr-offline':'1'},h('summary',{className:'vr-settings-disclosure'},tx('离线安装与其他操作','Offline installation & other actions')),h('div',{className:'vr-ia-ocr-offline-body'},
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
          busy?(function(){var p=value.progress||{},total=p.totalBytes,done=p.receivedBytes;
             if(p.phase==='downloading'&&Number.isSafeInteger(total)&&Number.isSafeInteger(done)&&total>0&&total<=64*1024*1024&&done>=0&&done<=total&&['registry','mirror'].includes(p.source))return h('div',{role:'status',className:'vr-hint'},h('p',null,tx('正在下载 PP-OCRv6','Downloading PP-OCRv6')+(p.source==='mirror'?tx('（镜像重试）',' (mirror retry)'):'')+' · '+(done/1048576).toFixed(1)+' / '+(total/1048576).toFixed(1)+' MiB'),h('progress',{value:done,max:total,'aria-label':tx('PP-OCRv6 下载进度','PP-OCRv6 download progress')}));
             return h('p',{className:'vr-hint',role:'status'},p.phase==='verifying'?tx('正在校验 PP-OCRv6 安装包…','Verifying PP-OCRv6 archive…'):p.phase==='installing'?tx('正在安装 PP-OCRv6 并校验安装结果…','Installing PP-OCRv6 and verifying the installation…'):tx('本地 OCR 安装或卸载正在进行。','Local OCR installation or removal is in progress.'));
           })():null,
          (ocrState.status==='error'||ocrState.error)?h('p',{className:'vr-failed',role:'alert'},String(ocrState.error||tx('本地 OCR 操作失败','Local OCR operation failed'))):null
        );
      }
      function maintenanceError(value,fallback){if(typeof value==='string'&&value.trim())return value.trim();if(value&&typeof value.message==='string'&&value.message.trim())return value.message.trim();return fallback;}
      function validUpdateProfile(profile){return typeof profile==='string'&&/^(?!\.{1,2}$)[A-Za-z0-9._-]+$/.test(profile);}
      function manualUpdateProfile(auto){
        if(!auto||!validUpdateProfile(auto.profile))return '<profile>';
        // These failures occur only after the server proved package ownership.
        var verifiedReasons=['cli-entry-missing','cli-entry-unresolved','source-cli-needs-loader','unverified-dsh-cli','node-entry-missing'];
        return auto.supported===true||verifiedReasons.includes(auto.reason)?auto.profile:'<profile>';
      }
      function manualUpdateVersion(result){var version=result&&typeof result.latestVersion==='string'?result.latestVersion.trim():'';return /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/i.test(version)?version:'<version>';}
      function canSelfUpdate(auto){return !!auto&&auto.supported===true&&validUpdateProfile(auto.profile)&&typeof auto.token==='string'&&!!auto.token.trim();}
      function resetConnectionTest(){var owner=testOwnerRef.current;if(!owner)return;owner.serial++;if(owner.controller)owner.controller.abort();owner.controller=null;setTestState({status:'idle',owner:owner,generation:owner.serial});}
      function runTestConnection(){
        if(!localPage()||typeof fetch!=='function'||testState.status==='running')return Promise.resolve();
        var owner=testOwnerRef.current;if(!owner||owner.controller)return Promise.resolve();
        var generation=++owner.serial,controller=new AbortController();owner.controller=controller;
        setTestState({status:'running',owner:owner,generation:generation});
        function publish(result){if(testOwnerRef.current!==owner||owner.serial!==generation)return;owner.controller=null;setTestState({status:'done',result:result,owner:owner,generation:generation});}
        return fetch('/_dsh/vision-router/test-connection',{cache:'no-store',signal:controller.signal}).then(function(response){return response.json().catch(function(){return undefined;}).then(function(body){if(!response.ok)throw new Error(body&&body.error?body.error:'HTTP '+response.status);return body;});}).then(function(body){publish(body||{ok:false,error:'empty response'});},function(error){publish({ok:false,error:error&&error.message?error.message:String(error)});});
      }
      function runUpdateCheck(force){if(!localPage()||typeof fetch!=='function'||updateState.status==='running')return Promise.resolve();setUpdateState({status:'running',result:updateState.result});return fetch('/_dsh/vision-router/update-check'+(force?'?force=1':''),{cache:'no-store'}).then(function(response){return response.json().catch(function(){return undefined;}).then(function(body){if(!response.ok)throw new Error(maintenanceError(body&&body.error,'HTTP '+response.status));return body;});}).then(function(body){if(!body||typeof body!=='object'||typeof body.ok!=='boolean')throw Error(tx('更新检查接口返回了无效响应','Update check returned an invalid response'));setUpdateState({status:'done',result:body});}).catch(function(error){setUpdateState({status:'done',result:{ok:false,error:error&&error.message?error.message:String(error)}});});}
      function runSelfUpdate(){var checked=updateState.result,auto=checked&&checked.autoUpdate;if(!localPage()||typeof fetch!=='function'||selfUpdateState.status==='running'||!checked||checked.ok!==true||checked.updateAvailable!==true||!canSelfUpdate(auto))return Promise.resolve();try{if(typeof window.confirm!=='function')throw Error(tx('更新确认不可用','Update confirmation unavailable'));if(window.confirm(tx('确认更新 Vision Router？更新完成后需要重启 DSH。','Update Vision Router? Restart DSH after the update.'))!==true)return Promise.resolve();}catch(error){setSelfUpdateState({status:'done',error:maintenanceError(error,tx('无法确认更新','Could not confirm update'))});return Promise.resolve();}setSelfUpdateState({status:'running'});return fetch('/_dsh/vision-router/self-update',{method:'POST',cache:'no-store',headers:{'x-dsh-vision-router-update-token':auto.token}}).then(function(response){return response.json().catch(function(){return undefined;}).then(function(body){if(!response.ok||!body||body.ok!==true)throw new Error(maintenanceError(body&&body.error,'HTTP '+response.status));return body;});}).then(function(body){setSelfUpdateState({status:'done',result:body});void runUpdateCheck(true);},function(error){setSelfUpdateState({status:'done',error:error&&error.message?error.message:String(error)});});}
      function openLogs(){if(!localPage()||typeof fetch!=='function')return Promise.resolve();setActionState({status:'running'});return fetch('/_dsh/vision-router/logs',{method:'POST',cache:'no-store'}).then(function(response){return response.json().catch(function(){return undefined;}).then(function(body){if(!response.ok||!body||body.ok!==true)throw new Error(maintenanceError(body&&body.error,'HTTP '+response.status));return body;});}).then(function(){setActionState({status:'logs-opened'});},function(error){setActionState({status:'error',error:error&&error.message?error.message:String(error)});});}
      function requestDesktopPermission(){if(!localPage()||typeof fetch!=='function')return;try{void fetch('/_dsh/vision-router/request-screenshot-permission',{method:'POST',cache:'no-store'}).catch(function(){});}catch(_){}}
      function reportFailures(failures){if(!localPage()||typeof fetch!=='function'||!Array.isArray(failures)||!failures.length)return;try{void fetch('/_dsh/vision-router/settings-save-diagnostics',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({failures:failures.slice(0,24)})}).catch(function(){});}catch(_){}}

      var routeSettings=obj(snapshot&&snapshot.value),wrapperRoute=typeof routeSettings.wrapperRoute==='string'&&routeSettings.wrapperRoute?routeSettings.wrapperRoute:'deepseek-vision',chainRoute=typeof routeSettings.chainRoute==='string'&&routeSettings.chainRoute?routeSettings.chainRoute:'vision-chain';
      var baseGroups=React.useMemo(function(){var raw=arr(catalog.groups),filtered;if(typeof helpers.filterVisionBackendGroups==='function'){try{filtered=helpers.filterVisionBackendGroups(raw,caps.capabilities);}catch(_){filtered=undefined;}}if(!Array.isArray(filtered)){filtered=raw.map(function(group){if(!group||typeof group.id!=='string')return undefined;var models=arr(group.models).filter(function(model){if(!model||typeof model.id!=='string'||!model.id)return false;var cap=caps.capabilities&&caps.capabilities[group.id]?caps.capabilities[group.id][model.id]:undefined;return !(cap&&cap.attemptable===false);});return Object.assign({},group,{models:models});}).filter(function(group){return group&&group.models.length;});}var wrapper=wrapperRoute,chain=chainRoute;return filtered.filter(function(group){return group&&group.id!=='vision-http'&&group.id!==wrapper&&group.id!==chain&&group.id!=='deepseek-official-native'&&!String(group.id).endsWith('-vision');});},[catalog.groups,caps.capabilities,wrapperRoute,chainRoute]);
      var groups=baseGroups,groupById=React.useMemo(function(){return new Map(groups.map(function(group){return [group.id,group];}));},[groups]);
      var searchIndex=React.useMemo(function(){
        if(!cardsOpen.picker)return [];
        var entries=[];
        groups.forEach(function(group){arr(group.models).forEach(function(model){if(!model||!model.id||model.id==='__vision_router_manual_model__')return;var label=model.name&&model.name!==model.id?model.name+' ('+model.id+')':model.id;entries.push({provider:group.id,model:model.id,label:label,group:group.name||group.id,hay:(group.id+' '+(group.name||'')+' '+model.id+' '+label).toLowerCase()});});});
        return entries;
      },[groups,!!cardsOpen.picker]);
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

      function hasDraft(key){return Object.prototype.hasOwnProperty.call(drafts,key);}
      function value(key,fallback){var out=hasDraft(key)?drafts[key]:saved[key];return out===undefined?fallback:out;}
      function toggleValue(key,fallback){return bool(value(key,fallback));}
      function setValue(key,next){setDrafts(function(previous){var copy=Object.assign({},previous);copy[key]=next;return copy;});setSaveState({status:'idle'});}
      function chainRows(){return chainDraft===undefined?chainUiRows(saved.providers):chainDraft;}
      function wrapperRows(){return wrapperDraft===undefined?expandWrappers(saved.wrappedProviders):wrapperDraft;}
      function guidanceRows(){var base=arr(saved.guidanceOverrides);return guidanceDraft===undefined?(base.length?base:[{kind:'',text:''}]):guidanceDraft;}
      function userHas(key){return hasOwn(user,key);}

      var numberMeta={timeoutMs:[1000,600000,1],visionTaskTimeoutMs:[1000,180000,1000],ocrTimeoutMs:[1000,120000,1],downscaleMaxPixels:[1000,100000000,1],cacheTtlSeconds:[0,31536000,1],cacheMaxEntries:[1,100000,1],visionDepthMaxCalls:[0,100,1],visionTurnBudgetMs:[0,600000,1000]};
      var boolKeys=new Set(['localOnlyVision','visionOnByDefault','freeFallback','tool','structuredVisionBootstrap','desktopScreenshot','downscale','cache','freeCloudFirst','autoWrapProviders','rewriteImages','routing','reverseRouting','progressiveTools','stealth']);
      function numberRun(key,raw){if(raw===''||raw===null||raw===undefined)return undefined;var n=Number(raw),meta=numberMeta[key];if(!meta||!Number.isFinite(n)||!Number.isInteger(n)||n<meta[0]||n>meta[1]||(n-meta[0])%meta[2]!==0)return undefined;if(key==='visionTurnBudgetMs'&&n!==0&&n<10000)return undefined;return {value:n};}
      function validServiceURL(value){try{var url=new URL(String(value));return (url.protocol==='http:'||url.protocol==='https:')&&!!url.hostname;}catch(_){return false;}}
      function draftRun(key,raw){
        if(boolKeys.has(key))return {value:bool(raw)};
        if(numberMeta[key])return numberRun(key,raw);
        if(key==='routingMode')return raw==='auto'||raw==='ordered'?{value:raw}:undefined;
        if(key==='routingPreference')return ['balanced','quality','speed','local'].includes(raw)?{value:raw}:undefined;
        if(key==='backgroundBenchmarking')return ['off','local-free','all'].includes(raw)?{value:raw}:undefined;
        if(key==='visionDepth')return raw==='fast'||raw==='standard'||raw==='deep'?{value:raw}:undefined;if(key==='ocrEngine')return raw==='auto'||raw==='tesseract'||raw==='vision'?{value:raw}:undefined;
        if(key==='textProvider'){var pair=obj(raw),p=String(pair.provider||'').trim(),m=String(pair.model||'').trim();if(!p&&!m)return {clear:true};return p&&m?{value:{provider:p,model:m}}:undefined;}
        if(key==='localOllama'||key==='localLmStudio'){var defaults=key==='localOllama'?{autoWarmup:true,baseURL:'http://127.0.0.1:11434/v1',model:'qwen2.5vl',maxTokens:4096,reasoningEffort:'none'}:{baseURL:'http://localhost:1234/v1',model:'',maxTokens:4096,reasoningEffort:'none'};var input=obj(raw);if(input.enabled===true&&((hasOwn(input,'model')&&!String(input.model||'').trim())||(hasOwn(input,'baseURL')&&!validServiceURL(input.baseURL))))return undefined;var parsed=parseLocal(raw,defaults);if(key==='localLmStudio'&&parsed.enabled===true&&String(parsed.model||'').trim()==='')return undefined;return {value:parsed};}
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
      var pageKeys={
        general:new Set(['providers','localOnlyVision','visionOnByDefault','freeFallback','routingMode','routingPreference','backgroundBenchmarking','localOllama','localLmStudio']),
        strategy:new Set(['tool','structuredVisionBootstrap','visionDepth','visionDepthMaxCalls','guidanceOverrides']),
        local:new Set(['desktopScreenshot','ocrEngine']),
        advanced:new Set(['wrappedProviders','downscale','downscaleMaxPixels','cache','cacheTtlSeconds','cacheMaxEntries','timeoutMs','visionTaskTimeoutMs','ocrTimeoutMs','visionTurnBudgetMs','freeCloudFirst','autoWrapProviders','proxy','proxyHosts','rewriteImages','routing','reverseRouting','textProvider','progressiveTools','stealth','wrapperRoute','chainRoute','extraVisionModels']),
        diagnostics:new Set([])
      };
      var invalidChainDraft=chainDraft!==undefined&&!validChain(chainRows());
      var invalidGuidanceDraft=guidanceDraft!==undefined&&!validGuidance(guidanceRows());
      var invalidWrapperDraft=wrapperDraft!==undefined&&!validWrapperRows(wrapperRows());
      var cardDirty=dirty||invalidChainDraft||invalidGuidanceDraft||invalidWrapperDraft;
      function pageOwns(id,key){var keys=pageKeys[id];return !!keys&&keys.has(key);}
      function pagePlan(id){return plan.filter(function(item){return pageOwns(id,item.key);});}
      function pageDirty(id){
        if(id==='general'&&invalidChainDraft)return true;
        if(id==='strategy'&&invalidGuidanceDraft)return true;
        if(id==='advanced'&&invalidWrapperDraft)return true;
        return pagePlan(id).length>0||invalidKeys.some(function(key){return pageOwns(id,key);});
      }
      function pageValid(id){
        if(id==='general'&&!validChain(chainRows()))return false;
        if(id==='strategy'&&!validGuidance(guidanceRows()))return false;
        if(id==='advanced'&&!validWrapperRows(wrapperRows()))return false;
        return !invalidKeys.some(function(key){return pageOwns(id,key);});
      }
      function discardPage(id){
        var keys=pageKeys[id]||new Set();
        if(keys.has('providers'))setChainDraft(undefined);
        if(keys.has('wrappedProviders'))setWrapperDraft(undefined);
        if(keys.has('guidanceOverrides'))setGuidanceDraft(undefined);
        setDrafts(function(previous){var next=Object.assign({},previous);keys.forEach(function(key){delete next[key];});return next;});
        setSaveState({status:'idle',page:id});
      }
      async function savePage(id){
        var items=pagePlan(id);
        if(!scope||typeof scope.set!=='function'||!writable||saving||!pageDirty(id)||!pageValid(id)||items.length===0)return;
        setSaveState({status:'saving',page:id});
        try{
          var outcome=await applyPlan(items);
          clearLanded(outcome.landedFields||[]);
          var offeredNewModels=afterLanded(items,outcome.landedFields||[],!outcome.failed);
          if(outcome.failed){
            reportFailures(outcome.failures);
            setSaveState({status:'error',page:id,error:tx('Host 未接受或未持久化这项设置，修改已保留。请检查允许范围/步进，或确认 DSH 与 Vision Router 版本匹配。','The Host did not accept or persist this setting. The edit was kept; check the allowed range/step and DSH/Vision Router version compatibility.'),failures:outcome.failures});
          }else{
            setSaveState({status:'saved',page:id});
            var guiding=id==='general'&&typeof helpers.readVisionGuideStep==='function'&&helpers.readVisionGuideStep()==='step2';
            if(!offeredNewModels&&!guiding&&id!=='strategy'&&id!=='general')setCardsOpen(function(previous){
              if(!previous||previous[id]!==true)return previous;
              var next=Object.assign({},previous);delete next[id];return next;
            });
          }
        }catch(error){
          var failure={field:'settings-plan',operation:'set',reason:'write-error',detail:error&&error.message?error.message:String(error)};
          reportFailures([failure]);
          setSaveState({status:'error',page:id,error:failure.detail,failures:[failure]});
        }
      }

      async function saveModelField(item,close){
        if(!writable||saving||modelSaveRef.current)return;
        modelSaveRef.current=true;setSaveState({status:'saving',page:'general'});
        try{
          if(!readbackEqual(item.key,obj(scope.getSnapshot().value)[item.key],saved[item.key]))throw Error(tx('配置已在另一端修改，请重新确认。','Configuration changed elsewhere; review and retry.'));
          var result=await applyPlan([item]);
          if(result.failed){reportFailures(result.failures);throw Error(tx('未能确认已保存，修改仍保留。','Save not confirmed; edits are retained.'));}
          clearLanded(result.landedFields);close();afterLanded([item],result.landedFields);
          setSaveState({status:'saved',page:'general'});
        }catch(error){setSaveState({status:'error',page:'general',error:String(error.message||error)});}
        finally{modelSaveRef.current=false;}
      }
      async function applyPlan(items){return commitPlan(scope,items,drafts);}
      function clearLanded(landed){var set=new Set(landed);if(set.has('providers'))setChainDraft(undefined);if(set.has('wrappedProviders'))setWrapperDraft(undefined);if(set.has('guidanceOverrides'))setGuidanceDraft(undefined);setDrafts(function(previous){var next=Object.assign({},previous);set.forEach(function(key){delete next[key];});return next;});}
      function afterLanded(items,landed,offer=true){var set=new Set(landed),added=[];if(set.has('desktopScreenshot')){var desktop=items.find(function(item){return item.key==='desktopScreenshot';});if(desktop&&desktop.run&&!desktop.run.clear&&bool(desktop.run.value))requestDesktopPermission();}if(set.has('extraVisionModels'))void loadCapabilities(true);
        if(set.has('providers')){
          var item=items.find(function(entry){return entry.key==='providers';});
          if(item&&item.run&&!item.run.clear){
            var previous=splitChain(saved.providers).users;
            added=splitChain(item.run.value).users.filter(function(row){return row.provider&&row.model&&!previous.some(function(old){return old.provider===row.provider&&old.model===row.model;});});
            
          }
        }
        ['localOllama','localLmStudio'].forEach(function(key){if(!set.has(key))return;var item=items.find(function(entry){return entry.key===key;});if(!item||!item.run||item.run.clear)return;var next=obj(item.run.value),old=obj(saved[key]),name=String(next.model||(key==='localOllama'?'qwen2.5vl':''));if(next.enabled!==true||!name||old.enabled===true&&['model','baseURL','format'].every(function(field){return old[field]===next[field];}))return;added.push({provider:'vision-http',model:(key==='localOllama'?'local-ollama/':'local-lmstudio/')+name});});
        if(offer&&localPage()&&added.length){
          var unique=added.filter(function(row,index){return added.findIndex(function(other){return row.provider===other.provider&&row.model===other.model;})===index;});
          cancelBenchmarkOperation();
          setBenchmarkOperation({});
          setBenchmarkModal({selection:unique[0],added:true,remaining:unique.slice(1)});
          void benchmarkStore.refresh();
          return true;
        }
        return false;
      }
      function cancelBenchmarkOperation(){var previous=operationRef.current;operationRef.current=null;if(previous)previous.abort();}
      function openModelOffer(row){if(!row.provider||!row.model)return;cancelBenchmarkOperation();var selected={provider:row.provider,model:row.model};setBenchmarkOperation({});setBenchmarkModal({selection:selected,confirmed:findCandidate(benchmarkStore.getSnapshot().body,selected)});void benchmarkStore.refresh();}
      function reportModalFailure(node,previous){
        try{if(node&&node.open&&typeof node.close==='function')node.close();}catch(_){}
        try{if(previous&&previous.isConnected&&typeof previous.focus==='function')previous.focus({preventScroll:true});}catch(_){}
        setActionState({status:'modal-error'});
      }
      function clearModalFailure(){setActionState(function(previous){return previous.status==='modal-error'?{status:'idle'}:previous;});}
      function closeBenchmark(){cancelBenchmarkOperation();setBenchmarkModal(undefined);setBenchmarkOperation({});}
      function nextBenchmarkOffer(){cancelBenchmarkOperation();var remaining=arr(benchmarkModal&&benchmarkModal.remaining);setBenchmarkOperation({});setBenchmarkModal(remaining.length?{selection:remaining[0],added:true,remaining:remaining.slice(1)}:undefined);}
      async function benchmarkAction(kind,selection,confirmed,jobId){
        if(!localPage()||operationRef.current)return;
        var controller=new AbortController();operationRef.current=controller;
        var identity=selection.provider+'/'+selection.model,initialCandidate=kind==='exact'?findCandidate(benchmarkStore.getSnapshot().body,selection):undefined;
        if(kind==='exact')controller.exactSettingsIdentity=benchmarkIdentity;
        setBenchmarkOperation({identity:identity,kind:kind,settingsIdentity:benchmarkIdentity,busy:true,message:kind==='exact'?tx('正在测试当前模型…','Testing exact model…'):tx('正在处理…','Working…')});
        try{
          var result;
          if(kind==='exact'){
            result=await capabilityRequest('capability-runtime','POST',selection,controller.signal,50000);
            if(!controller.signal.aborted)setBenchmarkOperation({identity:identity,kind:kind,settingsIdentity:benchmarkIdentity,verified:true,exactFingerprint:result.fingerprint,message:tx('已确认支持识图','Image input verified')+' · '+seconds(result.latencyMs)});
          }else if(kind==='cancel'){
            await capabilityRequest('capability-benchmark','DELETE',{jobId:jobId},controller.signal);
            if(!controller.signal.aborted)setBenchmarkOperation({identity:identity,message:tx('已请求取消','Cancellation requested')});
          }else{
            var fresh=await capabilityRequest('capability-benchmark','GET',undefined,controller.signal,5000),candidate=findCandidate(fresh,selection);
            if(controller.signal.aborted)return;
            if(!matchesConfirmedCandidate(candidate,confirmed))throw new Error(tx('模型配置已变化，请重新确认测评','Model configuration changed; confirm the test again'));
            result=await capabilityRequest('capability-benchmark','POST',{key:candidate.key,mode:'full',force:candidate.imageCapability==='text-only',confirmation:{fingerprint:confirmed.fingerprint,cloudCostWarning:confirmed.cloudCostWarning}},controller.signal);
            if(!controller.signal.aborted)setBenchmarkOperation({identity:identity,benchmarkFingerprint:confirmed.fingerprint,queuedId:result.job&&result.job.id,checkingSubmission:true,message:tx('测评已提交，可在后台继续','Benchmark submitted; it can continue in the background')});
          }
          if(!controller.signal.aborted){if(kind==='full'){await benchmarkStore.refresh();if(!controller.signal.aborted)setBenchmarkOperation(function(previous){return previous.identity===identity&&previous.queuedId===(result.job&&result.job.id)?Object.assign({},previous,{checkingSubmission:false}):previous;});}else{void benchmarkStore.refresh();if(kind==='exact')void loadCapabilities(true);}}
        }catch(error){if(!controller.signal.aborted){setBenchmarkOperation({identity:identity,kind:kind,settingsIdentity:benchmarkIdentity,exactFingerprint:kind==='exact'?(error.body&&error.body.fingerprint||(!(error.body&&error.body.code==='VISION_CHECK_UNSUPPORTED_IMAGE')&&initialCandidate&&initialCandidate.fingerprint)||undefined):undefined,message:kind==='exact'?(error.name==='AbortError'?tx('请求超时，请重试','Request timed out; retry'):failureMessage(error.body,error.status)):String(error.message||error),detail:kind==='exact'&&error.body?[error.body.code,error.body.error].filter(Boolean).join(' · '):undefined,error:true});void benchmarkStore.refresh();if(kind==='exact')void loadCapabilities(true);}}
        finally{if(operationRef.current===controller)operationRef.current=null;}
      }
      function benchmarkCells(row,persisted){return h(BenchmarkCells,{store:benchmarkStore,row:row,persisted:persisted,busy:!!benchmarkOperation.busy,onAction:benchmarkAction,onOpen:openModelOffer});}
      function benchmarkDialog(){if(!benchmarkModal)return null;var selected=benchmarkModal.selection,persisted=splitChain(saved.providers).users.some(function(row){return row.provider===selected.provider&&row.model===selected.model;})||localModelRows().some(function(row){return row.provider===selected.provider&&row.model===selected.model&&same(saved[row.key],value(row.key,{}));});return h(BenchmarkDialog,{store:benchmarkStore,benchmarkModal:benchmarkModal,benchmarkOperation:benchmarkOperation,modalRef:modalRef,onClose:closeBenchmark,onNext:nextBenchmarkOffer,onAction:benchmarkAction,onConfirm:setBenchmarkModal,persisted:persisted,settingsIdentity:benchmarkIdentity});}
      function routingExpert(){
        var mode=value('routingMode','auto'),preference=value('routingPreference','balanced'),background=value('backgroundBenchmarking','off'),active=saved.routingMode===undefined||saved.routingMode==='auto';
        function choices(key,label,items,current){return h('div',{className:'vr-owned-routing-group'},h('div',{className:'vr-label'},label),h('div',{className:'vr-routing-segment',role:'group','aria-label':label},items.map(function(item){return h('button',{key:item[0],type:'button',className:'vr-routing-choice','data-value':item[0],'data-active':current===item[0]?'1':'0','aria-pressed':current===item[0],disabled:mode!=='auto'||!writable||saving,onClick:function(){setValue(key,item[0]);}},item[1]);})));}
        return h('details',{className:'vr-routing-expert','data-vr-routing-settings-panel':'1'},h('summary',{className:'vr-settings-disclosure'},tx('选择偏好与后台测评','Selection preferences & background tests')),choices('routingPreference',tx('自动选择偏好','Auto selection preference'),[['balanced',tx('综合','Balanced')],['quality',tx('质量','Quality')],['speed',tx('速度','Speed')],['local',tx('本地','Local')]],preference),choices('backgroundBenchmarking',tx('后台补充能力数据','Background capability profiling'),[['off',tx('关闭','Off')],['local-free',tx('仅免费/本地','Free/local only')],['all',tx('所有模型','All models')]],background),h('p',{className:'vr-hint'},background==='all'?tx('保存后允许空闲时补测所有已配置模型，云端 API 可能产生费用。','After Save, idle profiling may test all configured models, including paid cloud APIs.'):background==='local-free'?tx('保存后只授权补测本地或免费后端。','After Save, only local/free backends are authorized.'):tx('后台测评独立授权，不会因开启 Auto 自动开启。','Background profiling is separately authorized; Auto never enables it automatically.')),mode!=='auto'?h('p',{className:'vr-hint'},tx('固定顺序模式不会运行后台测评。','Fixed order does not run background profiling.')):null,active&&saved.backgroundBenchmarking&&saved.backgroundBenchmarking!=='off'?h(RoutingRuntime,{store:benchmarkStore}):null);
      }
      async function resetField(key){if(cardDirty||!scope||typeof scope.unset!=='function'||!writable||saving)return;setSaveState({status:'saving'});var item={key:key,run:{clear:true}};try{var outcome=await applyPlan([item]);if(outcome.landed){clearLanded([key]);afterLanded([item],[key]);setSaveState({status:'saved'});}else{reportFailures(outcome.failures);setSaveState({status:'error',error:tx('恢复默认没有写入，原设置仍保留。','Reset did not land; the existing setting was kept.'),failures:outcome.failures});}}catch(error){setSaveState({status:'error',error:error&&error.message?error.message:String(error)});}}

      function card(children){return h('div',{className:'vr-ia-subcard'},children);}
      function override(key){return userHas(key)?h('span',{className:'vr-ia-badges'},h('button',{type:'button',className:'vr-reset',disabled:cardDirty||!writable||saving,title:tx('此项有用户设置，可恢复默认','User override; restore default'),onClick:function(){void resetField(key);}},tx('恢复默认','Reset'))):null;}
      function fieldHead(key,label){return h('div',{className:'vr-ia-field-head'},h('span',{className:'vr-label'},label),override(key));}
      function toggle(key,label,hint,disabled){return h('div',{className:'vr-ia-toggle-row'},h('div',{className:'vr-ia-grow'},h('div',{className:'vr-ia-field-head'},h('span',{className:'vr-label'},label),override(key)),hint?h('p',{className:'vr-hint'},hint):null),h('input',{type:'checkbox',role:key==='localOnlyVision'||key==='visionOnByDefault'?'switch':undefined,'aria-label':label,checked:toggleValue(key,key==='freeFallback'),disabled:disabled||!writable||saving,onChange:function(event){setValue(key,event.target.checked);}}));}
      function numberField(key,label,hint,min,max,disabled){var current=value(key,'');return h('div',{className:'vr-field'},fieldHead(key,label),h('input',{className:'vr-input',type:'number',min:min,max:max,step:numberMeta[key]?numberMeta[key][2]:1,value:current,disabled:disabled||!writable||saving,onChange:function(event){var text=event.target.value;setValue(key,text===''?'':Number(text));}}),hint?h('p',{className:'vr-hint'},hint):null,invalidKeys.includes(key)?h('p',{className:'vr-failed'},tx('输入值超出允许范围。','Value is outside the allowed range.')):null);}
      function textField(key,label,hint,disabled){return h('div',{className:'vr-field'},fieldHead(key,label),h('input',{className:'vr-input',value:String(value(key,'')||''),disabled:disabled||!writable||saving,onChange:function(event){setValue(key,event.target.value);}}),hint?h('p',{className:'vr-hint'},hint):null);}
      function textareaArray(key,label,hint,disabled){return h('div',{className:'vr-field'},fieldHead(key,label),h('textarea',{className:'vr-input vr-ia-textarea',value:arr(value(key,[])).join('\n'),disabled:disabled||!writable||saving,onChange:function(event){setValue(key,event.target.value.split(/\r?\n/).map(function(x){return x.trim();}).filter(Boolean));}}),hint?h('p',{className:'vr-hint'},hint):null);}
      function providerOptions(current){var nodes=[h('option',{value:'',key:'__empty'},tx('选择供应商…','Choose provider…'))];if(current&&!groupById.has(current))nodes.push(h('option',{value:current,key:'__stale-'+current},current+' '+tx('（已保存）','(saved)')));groups.forEach(function(group){nodes.push(h('option',{value:group.id,key:group.id},group.name&&group.name!==group.id?group.name+' ('+group.id+')':group.id));});return nodes;}
      function modelIdField(provider,current,allowAll,change,id){
        var group=groupById.get(provider),matches=boundedModelIdMatches(group&&group.models,current);
        return h(React.Fragment,null,h('input',{className:'vr-input vr-select','aria-label':tx('模型','Model'),'data-vr-model-selection':'model',list:id,value:current||'',placeholder:allowAll?tx('留空表示全部模型','Empty means all models'):tx('选择或输入模型 ID','Select or enter model ID'),disabled:!writable||saving||!provider,onChange:function(event){if(event.target.value!=='__vision_router_manual_model__')change(event.target.value);}}),h('datalist',{id:id},matches.map(function(model){return h('option',{key:model.id,value:model.id},modelName(group,model.id));})));
      }
      function scopeRow(row,index,rows,setRows){var ready=groups.length>0;function update(next){var copy=rows.map(function(item){return Object.assign({},item);});copy[index]=next;setRows(copy);setSaveState({status:'idle'});}function providerChanged(provider){var next=Object.assign({},row,{provider:provider,model:''});update(next);}function remove(){var copy=rows.filter(function(_,i){return i!==index;});setRows(copy.length?copy:[{provider:'',model:'',fallbacks:[]}]);setSaveState({status:'idle'});}return h('div',{className:'vr-chain-row',key:index},ready?h('select',{className:'vr-input vr-select','aria-label':tx('供应商','Provider'),value:row.provider||'',disabled:!writable||saving,onChange:function(event){providerChanged(event.target.value);}},providerOptions(row.provider||'')):h('input',{className:'vr-input',placeholder:'provider','aria-label':tx('供应商','Provider'),'data-vr-model-selection':'provider',value:row.provider||'',disabled:!writable||saving,onChange:function(event){providerChanged(event.target.value);}}),modelIdField(row.provider,row.model,true,function(model){update(Object.assign({},row,{model:model}));},'vr-model-ids-scope-'+index),h('button',{type:'button',className:'vr-reset',disabled:!writable||saving,onClick:remove},tx('移除','Remove')));}
      function modelSearchBox(rows,home){
        if(!home||!home.pickerOpen)return null;
        var query=String(modelSearch||'').trim().toLowerCase(),tokens=query.split(/\s+/).filter(Boolean),matches=[];
        var target=Number.isInteger(home.pickerIndex)&&rows[home.pickerIndex]?home.pickerIndex:-1;
        matches=boundedSearch(searchIndex,tokens);
        function close(restoreFocus){setModelSearch('');setModelNavigationHint(undefined);setPicked(undefined);if(!modelSaveRef.current)setSaveState({status:'idle'});home.closePicker(restoreFocus!==false);}
        function select(entry){
          if(entry.model==='__vision_router_manual_model__'||!groupById.get(entry.provider)?.models?.some(function(model){return model.id===entry.model;}))return;
          if(!writable||saving||!entry.provider||!entry.model||rows.some(function(row,index){return index!==target&&row.provider===entry.provider&&row.model===entry.model;}))return;
          setPicked(entry);setModelNavigationHint(undefined);setSaveState({status:'idle'});
        }
        function selectedRows(){
          var next=rows.slice(),index=target;
          if(index<0)index=next.findIndex(function(row){return !row.provider&&!row.model;});
          if(index<0)index=next.length;
          next[index]={provider:picked.provider,model:picked.model,fallbacks:[]};return next;
        }
        function confirmPick(stage){
          if(!picked||picked.model==='__vision_router_manual_model__'||!groupById.get(picked.provider)?.models?.some(function(model){return model.id===picked.model;})||saving||!writable||rows.some(function(row,index){return index!==target&&row.provider===picked.provider&&row.model===picked.model;}))return;
          var next=selectedRows();
          if(stage){setChainDraft(next);setSaveState({status:'idle'});close(true);return;}
          void saveModelField({key:'providers',run:{value:canonicalChain(saved.providers,next)}},function(){close(true);});
        }
        // The Host owns model creation. Its settings.section contract currently only
        // exposes close; use the actual accessible navigation in the enclosing
        // Settings shell when unambiguous, never a private class or global search.
        function goToHostModels(event){
          if(cardDirty||saving)return;
          var dialog=event&&event.currentTarget&&event.currentTarget.closest('dialog');
          var shell=dialog&&dialog.parentElement&&dialog.parentElement.closest('[role="dialog"][aria-modal="true"]');
          var label=typeof props.hostModelsLabel==='function'?props.hostModelsLabel():tx('模型','Models');
          var buttons=shell&&typeof label==='string'&&label.trim()?Array.from(shell.querySelectorAll(':scope > nav button')).filter(function(button){
            return !button.disabled&&button.getClientRects().length>0&&String(button.textContent||'').trim()===label.trim();
          }):[];
          if(buttons.length!==1){setModelNavigationHint(true);return;}
          // Release native top-layer inertness before activating Host navigation.
          try{if(dialog.open)dialog.close();}catch(_){setModelNavigationHint(true);return;}
          close(false);buttons[0].click();
        }
        return h('dialog',{ref:modelPickerRef,'data-vr-model-picker':'1',className:'vr-ia-model-picker','aria-labelledby':'vr-model-picker-title'},h('div',{className:'vr-ia-picker-head'},h('div',null,h('h3',{id:'vr-model-picker-title'},target>=0?tx('更换视觉模型','Replace vision model'):tx('添加视觉模型','Add vision model')),null),h('button',{type:'button',className:'vr-owned-dialog-close','aria-label':tx('关闭','Close'),disabled:saving,onClick:function(){close(true);}},'×')),h('label',{className:'vr-visually-hidden',htmlFor:'vr-model-search'},tx('搜索已配置的模型','Search configured models')),h('input',{id:'vr-model-search',className:'vr-input',type:'search','data-vr-model-search':'1',value:modelSearch,placeholder:tx('模型名或供应商…','Model name or provider…'),disabled:!writable||saving,onChange:function(event){setModelSearch(event.target.value);}}),h('div',{className:'vr-ia-model-search-results','aria-live':'polite'},matches.length?matches.slice(0,30).map(function(entry){var duplicate=rows.some(function(row,index){return index!==target&&row.provider===entry.provider&&row.model===entry.model;});return h('button',{type:'button',className:'vr-btn','data-vr-model-search-result':'1','data-vr-picker-provider':entry.provider,'data-vr-picker-model':entry.model,'aria-pressed':!!picked&&picked.provider===entry.provider&&picked.model===entry.model,key:entry.provider+'/'+entry.model,disabled:!writable||saving||duplicate,onClick:function(){select(entry);}},h('span',{className:'vr-ia-grow'},h('strong',null,entry.label),h('span',{className:'vr-hint'},entry.group)),duplicate?h('span',{className:'vr-hint'},tx('已添加','Added')):h('span',{className:'vr-ia-picker-check','aria-hidden':'true'},picked&&picked.provider===entry.provider&&picked.model===entry.model?uiGlyph('check'):null));}):h('p',{className:'vr-hint'},catalog.status==='loading'||catalog.status==='idle'?tx('正在读取 DSH 模型…','Loading DSH models…'):tx('没有匹配的模型。请尝试其他关键词，或先在 DSH 模型设置中配置。','No matching models. Try another search or configure the model in DSH Settings.')),matches.length>30?h('p',{className:'vr-hint'},tx('显示前 30 项，请缩小搜索范围。','Showing 30 results; refine your search.')):null),modelNavigationHint?h('p',{className:'vr-hint',role:'status'},tx('请关闭此弹窗，在 DSH 设置中选择「模型」。','Close this dialog and choose Models in DSH Settings.')):null,picked&&(!matches.slice(0,30).some(function(entry){return entry.provider===picked.provider&&entry.model===picked.model;})||chainDirty)?h('p',{className:'vr-hint',role:'status'},picked.provider+' / '+picked.model+(chainDirty?tx(' · 将保存模型列表的全部修改',' · Includes pending model-list edits'):'')):null,saveState.status==='error'?h('p',{className:'vr-failed',role:'alert'},saveState.error):null,h('div',{className:'vr-ia-picker-footer'},h('button',{type:'button',className:'vr-owned-text-action vr-ia-picker-secondary','data-vr-picker-host-models':'1',disabled:cardDirty||saving,title:cardDirty?tx('请先保存或放弃当前修改','Save or discard changes first'):'',onClick:goToHostModels},tx('前往 DSH 模型设置','Go to DSH model settings')),h('button',{type:'button',className:'vr-btn','data-vr-picker-cancel':'1',disabled:saving,onClick:function(){close(true);}},tx('取消','Cancel')),picked?h('button',{type:'button',className:'vr-owned-text-action','data-vr-picker-stage':'1',disabled:saving||!writable,onClick:function(){confirmPick(true);}},tx('稍后保存','Save later')):null,h('button',{type:'button',className:'vr-btn vr-btn-save','data-vr-picker-save':'1',disabled:!picked||!groupById.get(picked.provider)?.models?.some(function(model){return model.id===picked.model&&model.id!=='__vision_router_manual_model__';})||saving||!writable,onClick:function(){confirmPick(false);}},saving?tx('保存中…','Saving…'):chainDirty?tx('保存模型列表','Save model list'):target>=0?tx('保存更换','Save replacement'):tx('添加并保存','Add and save'))));
      }
      function egressInstructions(){
        return tx(
          '数据流向：云端识图（含免费兜底）会上传图片、裁剪和提示词。免费或免 Key 不等于离线。要停止上传，请打开本页的「开启后仅本地视觉」开关，然后点击「保存」。此开关仅限制 Vision Router 的视觉请求，不限制 Host 原生多模态模型的图片输入。云端聊天模型仍可能收到识图结果文字；要完全不出网，还需在聊天页选择本地聊天模型。',
          'Data flow: Cloud vision, including the free fallback, uploads images, crops and prompts. Free or keyless is not offline. To stop uploads from Vision Router, turn on the Enable local-only vision switch here and select Save. This does not control native Host multimodal image input. A cloud chat model may still receive result text; choose a local chat model in the composer to keep the whole workflow local.');
      }
      function egressNotice(localOnly,pending){
        return h('div',{className:'vr-ia-egress-flow','data-vr-egress-notice':'visible','data-vr-egress-policy':localOnly?'local-only':'cloud-allowed',key:'egress'},
          h('div',{className:'vr-ia-flow-row'},
            h('span',{className:'vr-ia-flow-node vr-ia-flow-image'},tx('图片与提示词','Images & prompts')),
            h('span',{className:'vr-ia-flow-arrow','aria-hidden':'true'},'→'),
            h('span',{className:'vr-ia-flow-node '+(localOnly?'vr-ia-flow-local':'vr-ia-flow-cloud')},localOnly?tx('仅允许本地视觉','Local vision only'):tx('允许云端视觉','Cloud vision allowed'))),
          h('p',{className:'vr-hint'},localOnly?tx('仅限制 DVR 视觉请求；原生图片输入和结果文字仍可能出网。','Applies to DVR vision only. Native image input and result text may still leave the device.'):tx('调用云端时上传图片、裁剪和提示词。','Cloud calls upload images, crops and prompts.')),
          pending?h('p',{className:'vr-hint','data-vr-egress-pending':'1',role:'status'},localOnly?tx('关闭仅本地视觉尚未保存；当前仍仅允许本地 DVR 视觉请求。','Turning off Local-only vision is unsaved; DVR vision remains local-only.'):tx('仅本地视觉尚未生效；保存前仍允许 DVR 云端视觉请求。','Local-only vision is not active yet; DVR cloud vision is still allowed until saved.')):null,
          h('details',{className:'vr-ia-flow-details'},h('summary',{className:'vr-settings-disclosure'},tx('了解数据流向','Data flow details')),h('p',{className:'vr-hint'},localOnly?tx('Vision Router 路由的图片只发给本机视觉模型；识图结果仍交给当前聊天模型，若它在云端，结果文字可能出网。Host 原生多模态模型的图片输入不由此开关控制。要完全本地，请在聊天页选本地聊天模型。','Images routed by Vision Router stay with local vision models. Results may still go to a cloud chat model. This switch does not control native Host multimodal image input; choose a local chat model to keep the workflow local.'):egressInstructions())));
      }
      function homeAddMenu(home){
        function choose(event,run){var menu=event&&event.currentTarget&&event.currentTarget.closest('details');if(menu){menu.open=false;var trigger=menu.querySelector('summary');if(trigger)trigger.focus({preventScroll:true});}run();}
        return h('details',{className:'vr-ia-add-model'},h('summary',{ref:addModelRef,'data-vr-home-add-model':'1'},h('svg',{className:'vr-ia-add-icon',viewBox:'0 0 16 16',width:14,height:14,fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round','aria-hidden':'true'},h('path',{d:'M8 3v10M3 8h10'})),h('span',{className:'vr-ia-add-label'},tx('添加视觉模型','Add vision model'))),
          h('div',{className:'vr-ia-actions'},
            h('button',{type:'button',className:'vr-btn','data-vr-home-add-dsh':'1',disabled:!writable||saving,onClick:function(event){choose(event,function(){home.pick();});}},tx('DSH 已配置模型','DSH models')),
            h('button',{type:'button',className:'vr-btn','data-vr-home-local-model':'1',disabled:!writable||saving,onClick:function(event){choose(event,function(){home.local('localOllama',true);});}},'Ollama'),
            h('button',{type:'button',className:'vr-btn','data-vr-home-local-lmstudio':'1',disabled:!writable||saving,onClick:function(event){choose(event,function(){home.local('localLmStudio',true);});}},'LM Studio')));
      }
      function modelMenu(row,index,rows,home){
        var label=row.model||tx('模型','Model');
        function action(event,kind){
          var menu=event.currentTarget.closest('details');if(menu)menu.open=false;
          if(kind==='replace'){home.pick(index);return;}
          var next=rows.slice();
          if(kind==='remove')next.splice(index,1);
          else{var target=index+(kind==='up'?-1:1);if(target<0||target>=rows.length)return;var item=next[index];next[index]=next[target];next[target]=item;}
          setChainDraft(next);setSaveState({status:'idle'});
          if(kind==='remove'){requestAnimationFrame(function(){addModelRef.current?.focus({preventScroll:true});});}else if(menu&&menu.isConnected)menu.querySelector('summary')?.focus({preventScroll:true});
        }
        function button(kind,copy,disabled){return h('button',{type:'button',className:'vr-btn','data-vr-model-action':kind,disabled:!writable||saving||disabled,onClick:function(event){action(event,kind);}},uiGlyph(kind),copy);}
        return h('details',{className:'vr-ia-model-edit vr-ia-model-menu',onBlur:function(event){if(!event.currentTarget.contains(event.relatedTarget))event.currentTarget.open=false;},onKeyDown:function(event){if(event.key==='Escape'&&event.currentTarget.open){event.preventDefault();event.stopPropagation();event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus();}}},
          h('summary',{className:'vr-btn','aria-label':tx('管理模型：','Manage model: ')+label,title:tx('管理模型','Manage model')},uiGlyph('dots')),
          h('div',{className:'vr-ia-model-menu-actions'},button('replace',tx('更换模型','Replace model')),button('up',tx('上移','Move up'),index===0),button('down',tx('下移','Move down'),index===rows.length-1),button('remove',tx('移除模型','Remove model'))));
      }
      function generalPage(expanded){
        var home=homeActions();
        var rows=chainRows(),configured=rows.filter(function(row){return row&&row.provider&&row.model;}),localModels=localModelRows(true),savedLocalModels=localModelRows(),savedModels=splitChain(saved.providers).users.filter(function(row){return row.provider&&row.model;});
        var localOnly=toggleValue('localOnlyVision',false),activeLocalOnly=bool(saved.localOnlyVision),localOnlyPending=localOnly!==activeLocalOnly,freeSaved=saved.freeFallback===undefined||bool(saved.freeFallback),freePending=toggleValue('freeFallback',true)!==freeSaved,fallback=!activeLocalOnly&&freeSaved;
        var readiness=savedModels.map(function(row){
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
          savedModels.length||savedLocalModels.length?tx('已添加识图模型','Vision models added'):
          fallback?tx('免费服务已启用 · 未验证连接','Free service enabled · Connection unverified'):
          tx('暂无可用识图模型','No vision model configured');
        var stale=catalog.status==='ready'?savedModels.filter(function(row){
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
            h('summary',{className:'vr-settings-disclosure'},tx('旧版 DSH 怎么设置？','Using an older DSH version?')),
            h('p',{className:'vr-hint'},tx(
              '旧版 DSH：llm-pi-ai 使用 input: [text, image]；llm-deepseek 使用 inputModalities: [text, image]。只有模型本身支持图片时才这样配置。经验证的 HTTP Chat Completions 通道也可能直接桥接；单独添加视觉能力标记不能开启图片传输。',
              'Older DSH: llm-pi-ai uses input: [text, image]; llm-deepseek uses inputModalities: [text, image]. Only declare image input if the model supports it. Verified HTTP Chat Completions may bridge; a capability label alone cannot enable image delivery.')));
        }
        return h(React.Fragment,null,card([h('div',{className:'vr-ia-status',key:'status','data-vr-model-status':'1'},localOnlyPending||activeLocalOnly||(!needsHostFix&&!hasBlocked&&(savedModels.length||savedLocalModels.length||fallback))?null:h('strong',null,status),stale.length?h('p',{className:'vr-failed'},tx('有已保存的识图模型当前不在可调用目录中；请到“诊断”重新检测。','A saved vision model is not currently in the callable catalog; re-detect it in Diagnostics.')):null,catalogFailureNotice()),h('div',{'data-vr-home-model-list':'1','data-vr-model-table':'1'},h('div',{className:'vr-ia-table-head','aria-hidden':'true'},h('span',null,tx('模型','Model')),h('span',null,tx('来源','Source')),h('span',null,tx('能力','Capability')),h('span',null,tx('操作','Actions'))),rows.map(function(row,index){if(!row.provider&&!row.model)return null;var persisted=savedModels.some(function(entry){return entry.provider===row.provider&&entry.model===row.model;});return h('div',{className:'vr-ia-model-summary','data-vr-home-benchmark':'1','data-vr-model-source':'dsh','data-vr-pending-model':persisted?undefined:'1',key:row.provider+'/'+row.model+'/'+rows.slice(0,index).filter(function(other){return other.provider===row.provider&&other.model===row.model;}).length},h('div',{className:'vr-ia-grow'},h('input',{type:'hidden','data-vr-model-selection':'provider',value:row.provider}),h('input',{type:'hidden','data-vr-model-selection':'model',value:row.model}),h('strong',{title:row.model},row.model||tx('未选择模型','No model selected')),persisted?null:h('span',{className:'vr-hint'},tx('待保存','Pending Save'))),h('span',{className:'vr-ia-model-origin',title:tx('DSH 已配置模型；实际数据出口由供应商及 Host 配置决定。','Model configured in DSH; data egress depends on the provider and Host configuration.')+' · '+row.provider},row.provider),benchmarkCells(row,persisted),modelMenu(row,index,rows,home));}),localModels.map(function(row){var persisted=savedLocalModels.some(function(entry){return entry.provider===row.provider&&entry.model===row.model&&same(saved[entry.key],value(entry.key,{}));});return h('div',{className:'vr-ia-model-summary','data-vr-home-benchmark':'1','data-vr-model-source':'local','data-vr-pending-model':persisted?undefined:'1',key:row.key},h('div',{className:'vr-ia-grow'},h('input',{type:'hidden','data-vr-model-selection':'provider',value:row.provider}),h('input',{type:'hidden','data-vr-model-selection':'model',value:row.model}),h('strong',{title:row.display},row.display),persisted?null:h('span',{className:'vr-hint'},tx('待保存','Pending Save'))),h('span',{className:'vr-ia-model-origin',title:row.label+' · '+tx('通过配置的连接地址访问；仅本地视觉模式会限制非本机地址。','Uses the configured service URL; Local-only vision restricts non-loopback endpoints.')},row.label+' · '+tx('本地','Local')),benchmarkCells(row,persisted),h('button',{type:'button',className:'vr-btn vr-ia-model-edit',disabled:!writable||saving,onClick:function(){home.local(row.key);}},tx('编辑','Edit')));}),h('div',{className:'vr-ia-model-summary','data-vr-free-model':'1','data-vr-model-source':'free'},h('div',{className:'vr-ia-grow'},h('strong',null,tx('内置免费视觉服务','Built-in free vision'))),h('span',{className:'vr-ia-model-origin',title:tx('OVHcloud · 云端；启用并调用时会发送图片、裁剪和提示词。','OVHcloud · Cloud; sends images, crops and prompts when enabled and used.')},tx('OVHcloud · 云端','OVHcloud · Cloud')),h('span',{className:'vr-ia-free-status','data-vr-free-pending':freePending?'1':undefined,title:activeLocalOnly?tx('仅本地视觉已生效；免费服务已暂停，原设置保留。','Local-only vision is active; free vision is paused and its preference retained.'):fallback?tx('免费服务已启用，连接尚未验证。','Free vision is enabled; connection has not been verified.'):tx('免费服务已关闭。','Free vision is disabled.')},activeLocalOnly?tx('已暂停','Paused'):fallback?tx('未验证','Unverified'):tx('已关闭','Disabled'),freePending?h('span',{className:'vr-free-pending-label'},tx('待保存','Pending Save')):null),h('div',{className:'vr-ia-free-actions'},override('freeFallback'),h('input',{type:'checkbox',role:'switch','aria-label':tx('内置免费视觉服务','Built-in free vision'),checked:toggleValue('freeFallback',true),disabled:localOnly||!writable||saving,onChange:function(event){setValue('freeFallback',event.target.checked);}})))),h('div',{className:'vr-ia-toggle-row','data-vr-home-routing':'1'},h('div',{className:'vr-ia-grow'},fieldHead('routingMode',tx('智能选择模型','Smart model selection')),h('p',{className:'vr-hint'},tx('优先实测能力，未测按配置顺序。','Measured strengths first, then configured order.'))),h('input',{type:'checkbox',role:'switch','aria-label':tx('智能选择模型','Smart model selection'),checked:value('routingMode','auto')==='auto',disabled:!writable||saving,onChange:function(event){setValue('routingMode',event.target.checked?'auto':'ordered');}})),routingExpert(),modelSearchBox(rows,home),home.localOpen?localEditor(home):null] ),h('button',{type:'button',className:'vr-ia-plugin-card-header vr-model-extra-disclosure vr-settings-disclosure','aria-expanded':!!expanded,'aria-label':tx('模型与会话选项','Model and session options'),onClick:function(){toggleCard('general');}},h('span',{className:'vr-model-extra-label'},tx('模型与会话选项','Model and session options'))),!expanded?null:card([(typeof helpers.readVisionGuideStep==='function'&&helpers.readVisionGuideStep()==='step2')?h('div',{className:'vr-guide-callout',key:'guide-callout'},h('div',{className:'vr-guide-callout-title'},tx('准备开始识图','Ready to try vision')),h('p',{className:'vr-guide-callout-body'},tx('配置所需模型并保存。保存后可选择测评，也可稍后从模型列表测评。','Set up and save your models. Choose whether to test after saving, or test later from the model list.')),h('button',{type:'button',className:'vr-btn vr-btn-save',disabled:cardDirty||saving,onClick:function(){if(cardDirty||saving)return;try{if(typeof helpers.continueVisionSettingsGuide==='function'){if(helpers.continueVisionSettingsGuide()!==true)return;}else if(typeof helpers.finishVisionSettingsGuide==='function')helpers.finishVisionSettingsGuide({complete:true});}catch(_){}setSaveState(function(previous){return Object.assign({},previous);});}},tx('继续体验识图','Try vision in chat'))):null,h('div',{className:'vr-field',id:'vr-vision-backend-chain','data-vr-guide-target':'vision-backend','data-vr-routing-mode':value('routingMode','auto'),key:'chain'},fieldHead('providers',tx('DSH 模型与基础顺序','DSH models & baseline order')),h('p',{className:'vr-hint'},tx('这是 DSH 模型的基础顺序。智能选择关闭或缺少可靠能力数据时按此顺序尝试；失败时自动切换。','This is the baseline DSH model order. It is used when smart selection is off or reliable evidence is missing; failures fall through automatically.')),toggle('visionOnByDefault',tx('新建原生视觉会话默认开启识图','Vision on by default for new native-image sessions'),tx('仅在新建顶层会话且初始聊天模型已验证支持原生图片时生效。不改变已有会话、文本模型路由或子智能体继承策略。','Applies only at creation of a top-level session with a verified native-image model. Existing sessions, text-only routes and subagent inheritance remain unchanged.'),false),readiness.filter(function(entry){return !localOnly&&(caps.status==='ready'||caps.status==='error')&&entry.state!=='evidence';}).map(function(entry,index){return h('div',{
          className:'vr-field',key:'readiness-'+index,'data-vr-model-readiness':entry.state
        },h('p',{className:entry.state==='text-only'||entry.state==='blocked'?'vr-failed':'vr-hint'},
          entry.row.model+'：'+readinessHint(entry)),advancedReadinessHelp(entry));}),
        !localOnly&&(caps.status==='ready'||caps.status==='error')&&readiness.some(function(entry){return entry.state==='text-only'||entry.state==='unknown';})?
          h('button',{type:'button',className:'vr-btn',onClick:invalidateCatalog},tx('重新检测','Recheck')):null)]),h('section',{'data-vr-home-privacy':'1',className:'vr-ia-privacy'},h('h3',{className:'vr-ia-privacy-heading'},tx('隐私与数据流向','Privacy & data flow')),h('div',{className:'vr-ia-privacy-grid'},egressNotice(activeLocalOnly,localOnlyPending),toggle('localOnlyVision',tx('开启后仅本地视觉','Enable local-only vision'),tx('保存后仅限制 Vision Router 的视觉请求。','After Save, restricts only Vision Router vision requests.'),false))));}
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
            h('summary',{className:'vr-settings-disclosure'},tx('高级识图设置','Advanced vision settings')),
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
      function localProviderCard(key,label,defaults,which,adding){var current=Object.assign({},defaults,obj(value(key,{}))),opened=which==='ollama'?open.ollama:open.lmstudio;function update(patch){setValue(key,Object.assign({},current,patch));}function sample(name,min,max){return h('div',{className:'vr-field'},h('span',{className:'vr-label'},name),h('input',{className:'vr-input',type:'number',step:'0.1',min:min,max:max,value:current[name]===undefined?'':current[name],disabled:!writable||saving,onChange:function(event){var patch={};patch[name]=event.target.value===''?undefined:Number(event.target.value);update(patch);}}));}return card([adding?null:h('div',{className:'vr-ia-backend-head',key:'head'},h('label',null,tx('启用此连接','Enable connection')),h('input',{type:'checkbox',role:'switch','aria-label':label,checked:current.enabled===true,disabled:!writable||saving,onChange:function(event){update({enabled:event.target.checked});}})),h('div',{className:'vr-field',key:'model'},h('label',{className:'vr-label',htmlFor:'vr-local-model-'+key},tx('模型','Model')),h('input',{id:'vr-local-model-'+key,className:'vr-input',value:String(current.model||''),disabled:!writable||saving,onChange:function(event){update({model:event.target.value});}}),(current.enabled||adding)&&!String(current.model||'').trim()?h('p',{className:'vr-failed'},tx('请输入模型标识。','Enter a model ID.')):null),h('div',{className:'vr-field',key:'url'},h('label',{className:'vr-label',htmlFor:'vr-local-url-'+key},tx('服务地址','Service URL')),h('input',{id:'vr-local-url-'+key,className:'vr-input',value:String(current.baseURL||''),disabled:!writable||saving,onChange:function(event){update({baseURL:event.target.value});}}),(current.enabled||adding)&&!validServiceURL(current.baseURL)?h('p',{className:'vr-failed'},tx('请输入有效的 HTTP 或 HTTPS 服务地址。','Enter a valid HTTP or HTTPS service URL.')):null),h('button',{type:'button',className:'vr-local-advanced vr-settings-disclosure','aria-expanded':opened,onClick:function(){setOpen(Object.assign({},open,which==='ollama'?{ollama:!opened}:{lmstudio:!opened}));}},tx('高级连接设置','Advanced connection settings')),opened?h('div',{className:'vr-ia-subgrid',key:'advanced'},which==='ollama'?h('div',{className:'vr-ia-toggle-row',style:{gridColumn:'1/-1'},key:'warmup'},h('div',{className:'vr-ia-grow'},h('label',{className:'vr-label',htmlFor:'vr-ollama-auto-warmup'},tx('自动预热','Automatic warmup')),h('p',{className:'vr-hint'},tx('关闭后不再因启动、设置变更或含图步骤自动预加载。实际识图仍可按需加载，成功调用后仍可续租，不会卸载已驻留的模型。','When off, startup, settings changes and image steps no longer preload automatically. Real vision requests still load on demand and can renew residency after success. This does not unload an already resident model.'))),h('input',{id:'vr-ollama-auto-warmup',type:'checkbox',role:'switch','aria-label':tx('自动预热','Automatic warmup'),checked:current.autoWarmup!==false,disabled:!writable||saving,onChange:function(event){update({autoWarmup:event.target.checked});}})):null,h('div',{className:'vr-field'},h('span',{className:'vr-label'},tx('请求协议','Request protocol')),h('select',{className:'vr-input',value:current.format==='anthropic'?'anthropic':current.format==='lmstudio'?'lmstudio':'openai',disabled:!writable||saving,onChange:function(event){update({format:event.target.value});}},h('option',{value:'openai'},'OpenAI'),h('option',{value:'anthropic'},'Anthropic'),which==='lmstudio'?h('option',{value:'lmstudio'},tx('LM Studio 原生','LM Studio native')):null)),h('div',{className:'vr-field'},h('span',{className:'vr-label'},tx('最大输出 token','Max output tokens')),h('input',{className:'vr-input',type:'number',step:'256',min:'256',max:'32768',value:String(current.maxTokens||4096),disabled:!writable||saving,onChange:function(event){update({maxTokens:Number(event.target.value)});}})),h('div',{className:'vr-field'},h('span',{className:'vr-label'},tx('推理强度','Reasoning effort')),h('select',{className:'vr-input',value:String(current.reasoningEffort||defaults.reasoningEffort||'provider_default'),disabled:!writable||saving||(which==='lmstudio'?current.format!=='lmstudio':current.format==='anthropic'),onChange:function(event){update({reasoningEffort:event.target.value});}},h('option',{value:'provider_default'},tx('服务端默认','Provider default')),h('option',{value:'none'},tx('关闭推理','Disable reasoning')),h('option',{value:'low'},'low'),h('option',{value:'medium'},'medium'),h('option',{value:'high'},'high'),h('option',{value:'max'},'max'))),sample('temperature',0,2),sample('top_p',0,1)):null]);}
      function localEditor(home){
        var key=home.localKey,adding=home.localAdding===true,validLocal=key&&(!adding||draftRun(key,Object.assign({},obj(value(key,{})),{enabled:true}))!==undefined)&&!invalidKeys.includes(key);
        function confirm(stage){if(!validLocal||!writable||saving)return;var next=Object.assign({},obj(value(key,{})),adding?{enabled:true}:{});if(stage){if(adding)setValue(key,next);home.closeLocal(true);return;}var run=draftRun(key,next);if(run)void saveModelField({key:key,run:run},function(){home.closeLocal(true);});}
        return h('dialog',{ref:localEditorRef,'data-vr-local-model-editor':'1',className:'vr-ia-model-picker vr-owned-local-editor','aria-labelledby':'vr-local-editor-title',onCancel:function(event){event.preventDefault();event.stopPropagation();if(!modelSaveRef.current)home.closeLocal(false);}},
          h('div',{className:'vr-ia-picker-head'},h('div',null,h('h3',{id:'vr-local-editor-title'},!key?tx('添加本地模型','Add local model'):(adding?tx('添加 ','Add '):tx('编辑 ','Edit '))+(key==='localOllama'?'Ollama':'LM Studio')),key?null:h('p',{className:'vr-hint'},tx('选择视觉服务','Choose a vision service'))),h('button',{type:'button',className:'vr-owned-dialog-close','aria-label':tx('关闭','Close'),disabled:saving,onClick:function(){home.closeLocal(false);}},h('svg',{viewBox:'0 0 16 16',width:16,height:16,fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round','aria-hidden':'true'},h('path',{d:'m4 4 8 8m0-8-8 8'})))),
          key?h(React.Fragment,null,h('p',{className:'vr-hint'},key==='localOllama'?tx('请先运行 Ollama，并确认目标模型已下载。','Start Ollama and download the target model first.'):tx('请先在 LM Studio 的 Developer 页面启动本地服务。','Start the local server in LM Studio’s Developer page first.')),localModelCards(key,adding)):h('div',{className:'vr-ia-model-search-results'},h('button',{type:'button',className:'vr-btn',onClick:function(){home.local('localOllama',true);}},'Ollama'),h('button',{type:'button',className:'vr-btn',onClick:function(){home.local('localLmStudio',true);}},'LM Studio')),
          saveState.status==='error'?h('p',{className:'vr-failed',role:'alert'},saveState.error):null,h('div',{className:'vr-ia-picker-footer'},h('button',{type:'button',className:'vr-btn','data-vr-local-editor-cancel':'1',disabled:saving,onClick:function(){home.closeLocal(false);}},tx('取消','Cancel')),key?h('button',{type:'button',className:'vr-owned-text-action','data-vr-local-editor-done':'1',disabled:!writable||saving||!validLocal,onClick:function(){confirm(true);}},tx('稍后保存','Save later')):null,key?h('button',{type:'button',className:'vr-btn vr-btn-save','data-vr-local-editor-save':'1',disabled:!writable||saving||!validLocal,onClick:function(){confirm(false);}},saving?tx('保存中…','Saving…'):adding?tx('添加并保存','Add and save'):tx('保存连接','Save connection')):null));
      }
      function localModelCards(only,adding){return [only!=='localOllama'?null:localProviderCard('localOllama','Ollama',{enabled:false,baseURL:'http://127.0.0.1:11434/v1',model:'qwen2.5vl',format:'openai',maxTokens:4096,reasoningEffort:'none'},'ollama',adding),only!=='localLmStudio'?null:localProviderCard('localLmStudio','LM Studio',{enabled:false,baseURL:'http://localhost:1234/v1',model:'',format:'openai',maxTokens:4096,reasoningEffort:'none'},'lmstudio',adding)];}
      function localModelRows(includeDraft){return [['localOllama','Ollama','local-ollama','qwen2.5vl'],['localLmStudio','LM Studio','local-lmstudio','']].map(function(entry){var current=obj(includeDraft?value(entry[0],{}):saved[entry[0]]),name=String(current.model||entry[3]);return {key:entry[0],label:entry[1],provider:'vision-http',model:entry[2]+'/'+name,display:name,enabled:current.enabled===true&&!!name};}).filter(function(row){return row.enabled;});}
      function localPageContent(){return h(React.Fragment,null,optionalOcrPanel(),card([h('div',{className:'vr-field vr-ia-ocr-default',key:'ocr-engine'},fieldHead('ocrEngine',tx('OCR 默认引擎','Default OCR engine')),h('select',{className:'vr-input',value:String(value('ocrEngine','auto')||'auto'),disabled:!writable||saving,onChange:function(event){setValue('ocrEngine',event.target.value);}},h('option',{value:'auto'},tx('自动','Auto')),h('option',{value:'tesseract'},tx('仅 Tesseract','Tesseract only')),h('option',{value:'vision'},tx('仅视觉模型','Vision model only'))),h('p',{className:'vr-hint'},tx('自动：优先 PP-OCRv6，其次 Tesseract，最后视觉模型。单次调用显式指定的引擎始终优先。','Auto: PP-OCRv6, then Tesseract, then vision. An explicitly selected per-call engine always takes priority.')))]),card([toggle('desktopScreenshot',tx('允许 Agent 读取桌面截图','Allow the agent to capture the desktop'),tx('这是独立的隐私权限；macOS 上保存为开启后会立即触发屏幕录制权限检查。','This is a separate privacy permission; on macOS saving it enabled immediately triggers the screen-recording permission check.'))]));}
      function wrappersEditor(){var rows=wrapperRows();return h('div',{className:'vr-field'},fieldHead('wrappedProviders',tx('哪些聊天模型可以开启识图','Which chat models can use Vision mode')),h('p',{className:'vr-hint'},tx('通常无需修改；模型留空表示整个 Provider。','Usually leave this alone; an empty model means the whole provider.')),rows.map(function(row,index){return scopeRow(row,index,rows,setWrapperDraft);}),h('button',{type:'button',className:'vr-btn',disabled:!writable||saving,onClick:function(){setWrapperDraft(rows.concat([{provider:'',model:''}]))}},tx('+ 添加范围','+ Add scope')));}
      function textProviderEditor(){var current=Object.assign({provider:'',model:''},obj(value('textProvider',{}))),ready=groups.length>0;return h('div',{className:'vr-field'},fieldHead('textProvider',tx('文字回退模型','Text fallback model')),h('div',{className:'vr-chain-row'},ready?h('select',{className:'vr-input',value:current.provider||'',disabled:!writable||saving,onChange:function(event){setValue('textProvider',{provider:event.target.value,model:''});}},providerOptions(current.provider||'')):h('input',{className:'vr-input',value:current.provider||'',disabled:!writable||saving,onChange:function(event){setValue('textProvider',{provider:event.target.value,model:current.model||''});}}),modelIdField(current.provider,current.model,false,function(model){setValue('textProvider',{provider:current.provider||'',model:model});},'vr-model-ids-text')),invalidKeys.includes('textProvider')?h('p',{className:'vr-failed'},tx('Provider 和 model 必须同时填写，或同时留空恢复默认。','Provider and model must both be filled, or both left empty to restore the default.')):null);}
      function advancedPage(){var routing=toggleValue('routing',false),turnBudget=Number(value('visionTurnBudgetMs',0))||0,customBudget=turnBudget>0;return h(React.Fragment,null,card([h('h4',{className:'vr-ia-subtitle',key:'p'},tx('性能与稳定性','Performance & stability')),toggle('downscale',tx('自动缩放','Auto downscale')),numberField('downscaleMaxPixels',tx('图片像素上限','Image pixel limit'),null,1000,100000000),toggle('cache',tx('识图缓存','Vision answer cache')),numberField('cacheTtlSeconds',tx('缓存有效期（秒）','Cache TTL (seconds)'),null,0,31536000),numberField('cacheMaxEntries',tx('最大缓存数量','Maximum cached answers'),null,1,100000),h('h4',{className:'vr-ia-subtitle',key:'t'},tx('超时','Timeouts')),numberField('timeoutMs',tx('单次模型请求','Single model request'),tx('毫秒。','Milliseconds.'),1000,600000),numberField('visionTaskTimeoutMs',tx('单次识图任务超时','Single vision-task timeout'),tx('包含本次识图内部的重试和备用模型；最长 180 秒。它不会增加本轮视觉时间上限。','Includes retries and fallbacks for this vision task; maximum 180s. It does not extend the whole-turn vision deadline.'),1000,180000),numberField('ocrTimeoutMs',tx('OCR 任务','OCR task'),null,1000,120000),h('div',{className:'vr-field',key:'budget'},fieldHead('visionTurnBudgetMs',tx('首次识图后的整轮时间上限','Whole-turn limit after first vision call')),h('select',{className:'vr-input',value:customBudget?'custom':'unlimited',disabled:!writable||saving,onChange:function(event){setValue('visionTurnBudgetMs',event.target.value==='unlimited'?0:(turnBudget>0?turnBudget:180000));}},h('option',{value:'unlimited'},tx('不限制（推荐）','Unlimited (recommended)')),h('option',{value:'custom'},tx('自定义','Custom'))),customBudget?numberField('visionTurnBudgetMs',tx('上限（毫秒）','Limit (ms)'),null,10000,600000):null)]),card([h('h4',{className:'vr-ia-subtitle',key:'cost'},tx('模型顺序与成本','Model order & cost')),toggle('freeCloudFirst',tx('免费云模型优先','Try free cloud models first'))]),card([h('h4',{className:'vr-ia-subtitle',key:'scope'},tx('识图模式范围','Vision mode scope')),toggle('autoWrapProviders',tx('自动允许已启用模型使用识图','Automatically allow enabled models to use Vision mode')),wrappersEditor()]),card([h('h4',{className:'vr-ia-subtitle',key:'network'},tx('网络','Network')),h('p',{className:'vr-hint',key:'network-authority'},tx('默认沿用 DSH/Host 的网络出口；只有需要让视觉请求走不同出口时才填写下方覆盖。','By default Vision Router follows the DSH/Host network path. Use the override below only when vision requests need a different egress route.')),textField('proxy',tx('视觉专用代理覆盖','Vision-only proxy override'),tx('留空即沿用 DSH/Host；支持 http(s)://、socks5://，并兼容旧 socks5h://。','Leave empty to follow DSH/Host; supports http(s):// and socks5://, with legacy socks5h:// compatibility.')),textareaArray('proxyHosts',tx('视觉代理覆盖域名','Vision proxy override hosts'),tx('仅在上方覆盖非空时生效；每行一个，其余请求继续沿用 DSH/Host。','Used only when the override above is non-empty; one host per line. All other requests keep the DSH/Host path.'))]),card([h('h4',{className:'vr-ia-subtitle',key:'compat'},tx('兼容模式','Compatibility')),toggle('rewriteImages',tx('保护纯文本模型','Protect text-only models')),toggle('routing',tx('整轮视觉路由（旧工作流）','Whole-turn vision routing (legacy workflow)')),routing?toggle('reverseRouting',tx('纯文字消息继续使用聊天模型','Keep text-only messages on the chat model')):null,routing?textProviderEditor():null]),card([h('button',{type:'button',className:'vr-btn',key:'dev',onClick:function(){setOpen(Object.assign({},open,{developer:!open.developer}));}},open.developer?tx('隐藏开发者设置','Hide developer settings'):tx('显示开发者设置','Show developer settings')),open.developer?h('div',{className:'vr-ia-dev',key:'body'},toggle('progressiveTools',tx('渐进式工具暴露','Progressive tool exposure')),h('p',{className:'vr-hint',key:'progressive-restart'},tx('保存后需重启 DSH 才生效。','Restart DSH after saving for this change to take effect.')),toggle('stealth','Stealth'),textField('wrapperRoute',tx('包装路由名','Wrapper route name')),textField('chainRoute',tx('视觉链路由名','Vision chain route name')),textareaArray('extraVisionModels',tx('额外视觉能力标记','Extra vision capability labels'),tx('只有诊断发现模型未声明图片能力时才需要。','Needed only when diagnostics show missing image-capability metadata.'))):null]));}
      function diagnosticValue(label,valueText){return h('div',{className:'vr-ia-diag-row',key:label},h('span',null,label),h('strong',null,valueText));}
      function updatePanel(){if(!local)return null;var result=updateState.result,auto=result&&result.autoUpdate,current=result&&result.currentVersion?result.currentVersion:tx('检测中','Checking'),latest=result&&result.latestVersion?result.latestVersion:'—',available=result&&result.ok===true&&result.updateAvailable===true,profile=manualUpdateProfile(auto),manualVersion=manualUpdateVersion(result),spec='dsh-vision-router@'+manualVersion,pnpm='pnpm dsh plugin --profile '+profile+' add '+spec,npx='npx @deepseek-ai/dsh plugin --profile '+profile+' add '+spec;return card([h('h4',{className:'vr-ia-subtitle',key:'title'},tx('版本更新','Updates')),h('p',{className:'vr-hint',key:'status'},updateState.status==='running'?tx('正在检查更新…','Checking for updates…'):result&&result.ok===false?tx('更新检查失败：','Update check failed: ')+String(result.error||'unknown'):available?tx('发现新版本：v','Update available: v')+latest+tx('（当前 v',' (current v')+current+')':result&&result.ok===true?tx('已是最新版本 v','Up to date: v')+current:tx('尚未检查','Not checked yet')),h('div',{className:'vr-ia-actions',key:'actions'},h('button',{type:'button',className:'vr-btn',disabled:updateState.status==='running',onClick:function(){void runUpdateCheck(true);}},tx('检查更新','Check for updates')),available&&canSelfUpdate(auto)?h('button',{type:'button',className:'vr-btn vr-btn-save',disabled:selfUpdateState.status==='running',onClick:function(){void runSelfUpdate();}},selfUpdateState.status==='running'?tx('更新中…','Updating…'):tx('一键更新','Update now')):null),selfUpdateState.status==='done'&&selfUpdateState.result?h('p',{className:'vr-hint',key:'updated'},tx('更新完成，请重启 DSH。','Update complete. Restart DSH.')):selfUpdateState.error?h('p',{className:'vr-failed',key:'uerr'},String(selfUpdateState.error)):null,available&&!canSelfUpdate(auto)?h('div',{className:'vr-ia-manual',key:'manual'},h('p',{className:'vr-hint'},tx('当前安装方式不支持安全的一键更新，请使用与你当前 DSH 安装方式一致的命令：','This install method cannot be safely auto-updated. Use the command matching your DSH installation:')),profile==='<profile>'||manualVersion==='<version>'?h('p',{className:'vr-failed',role:'status'},tx('请先确认实际运行的 DSH Profile 和目标版本，再替换占位符；不要直接执行下面的命令。','Verify the active DSH profile and target version, then replace the placeholders; do not run the commands as written.')):null,h('code',{className:'vr-ia-code'},pnpm),h('code',{className:'vr-ia-code'},npx)):null]);}
      function hostOwnedDeepSeekNotice(){
        var state=testState.status==='done'&&testState.result&&testState.result.stealth;
        if(!state||state.reason!=='host-owned-official-unavailable')return null;
        return h('p',{className:'vr-hint vr-stealth-notice',role:'status','data-vr-host-owned-deepseek':'1'},tx(
          '检测到官方 DeepSeek provider 被禁用或不可用，但当前 DSH 已由 Host 负责该路由。Vision Router 不会自行重建它。请重新启用 llm-deepseek，再使用识图包装器或识图开关。',
          'The official DeepSeek provider is unavailable or disabled and this route belongs to the DSH Host. Vision Router will not recreate it. Re-enable llm-deepseek, then use the Auto Vision wrapper or Vision control.'));
      }
      function freeFallbackCapacity(){
        var count=arr(caps.builtinFallback).length,rpm=Number(caps.anonymousRpmPerModel);
        if(caps.status!=='ready'||!count||!Number.isFinite(rpm)||rpm<=0)return null;
        return diagnosticValue(tx('免费模型理论速率上限','Free model nominal rate limit'),count+' × '+rpm+' = '+(count*rpm)+' RPM');
      }
      function catalogFailureNotice(){
        var failures=arr(catalog.failures);
        if(!failures.length)return null;
        var detail=failures.slice(0,20).map(function(row){return String(row&&row.name||row&&row.id||tx('未知供应商','Unknown provider'))+': '+String(row&&row.message||row&&row.error||tx('目录加载失败','Catalog unavailable')).slice(0,300);}).join(' · ');
        return h('p',{className:'vr-failed',role:'status','data-vr-catalog-partial':'1'},tx('部分供应商的模型目录加载失败：','Some provider catalogs could not be loaded: ')+detail);
      }
      function diagnosticsPage(){var providerCount=groups.length,modelCount=groups.reduce(function(total,group){return total+arr(group&&group.models).length;},0),configured=splitChain(saved.providers).users.filter(function(row){return row&&row.provider&&row.model;}).length,ollama=obj(saved.localOllama),lm=obj(saved.localLmStudio),testText=!local?tx('仅本机可见','Local only'):testState.status==='running'?tx('检测中','Checking'):testState.status==='done'&&testState.result&&testState.result.ok===true?tx('连接正常','Connected'):testState.status==='done'?tx('连接失败','Failed'):tx('未检测','Not checked'),capsText=caps.status==='ready'?tx('正常','Ready'):caps.status==='loading'?tx('检测中','Checking'):caps.status==='error'?tx('不可用','Unavailable'):tx('未检测','Not checked');var rows=[[tx('设置协议','Settings contract'),String(value('settingsContractRevision','—'))],[tx('模型目录','Model catalog'),catalog.status==='ready'?tx('正常','Ready'):catalog.status==='loading'?tx('检测中','Checking'):tx('不可用','Unavailable')],[tx('图片能力元数据','Image capability metadata'),capsText],[tx('可选 Provider','Selectable providers'),String(providerCount)],[tx('可选模型','Selectable models'),String(modelCount)],[tx('已配置识图模型','Configured vision models'),String(configured+localModelRows().length)],[tx('内置免费兜底','Built-in free fallback'),bool(saved.localOnlyVision)?tx('仅本地模式下暂停','Paused by local-only policy'):bool(saved.freeFallback===undefined?true:saved.freeFallback)?(caps.builtinFallback.length?tx('已启用，','Enabled, ')+caps.builtinFallback.length+tx(' 个模型',' models'):tx('已启用','Enabled')):tx('已关闭','Disabled')],[tx('后端连接','Backend connection'),testText],[tx('Ollama','Ollama'),(ollama.enabled===true?tx('已启用','Enabled'):tx('未启用','Disabled'))],[tx('LM Studio','LM Studio'),(lm.enabled===true?tx('已启用','Enabled'):tx('未启用','Disabled'))],[tx('桌面截图','Desktop capture'),(bool(saved.desktopScreenshot)?tx('已启用','Enabled'):tx('未启用','Disabled'))],[tx('网络出口','Network egress'),(String(saved.proxy||'').trim()?tx('视觉专用覆盖','Vision-only override'):tx('DSH/Host（默认）','DSH/Host (default)'))],[tx('识图结果去向','Vision result destination'),tx('当前聊天模型（可能为云端）','Current chat model (may be remote)')],[tx('远程设置','Remote settings'),local?(bool(saved.allowRemoteSettings===undefined?true:saved.allowRemoteSettings)?tx('已启用','Enabled'):tx('未启用','Disabled')):tx('继承 Host 权限','Host-authorized')]];function limitOrigin(key){return hasOwn(snapshot.user,key)?tx('用户设置','User override'):hasOwn(snapshot.base,key)?'Profile / Composition':tx('默认','Default');}function duration(key,fallback){var raw=Number(saved[key]===undefined?fallback:saved[key]);return (key==='visionTurnBudgetMs'&&raw===0?tx('不限制','Unlimited'):String(raw/1000)+tx(' 秒','s'))+' · '+limitOrigin(key);}rows.push([tx('单次识图任务超时','Single vision-task timeout'),duration('visionTaskTimeoutMs',120000)],[tx('首次识图后的整轮时间上限','Whole-turn limit after first vision call'),duration('visionTurnBudgetMs',0)]);function supportText(){return tx('此报告仅包含当前已生效设置和已读取的状态，并非完整运行时诊断。反馈问题时，请附准确的 DVR / DSH 版本、最小复现步骤和脱敏错误信息；不要附密钥、私密对话、图片或未脱敏路径。','This report contains active settings and observed status only; it is not a full runtime diagnosis. For support, include exact DVR / DSH versions, minimal reproduction steps and sanitized errors. Do not include keys, private conversations, images or unredacted paths.');}function reportText(){return [tx('Vision Router 诊断信息','Vision Router diagnostics')].concat(rows.map(function(row){return row[0]+': '+row[1];}),[supportText()]).join('\n');}async function copyReport(){try{if(typeof navigator==='undefined'||!navigator.clipboard||typeof navigator.clipboard.writeText!=='function')throw Error(tx('剪贴板不可用，请展开诊断信息手动复制。','Clipboard unavailable. Expand diagnostics to copy manually.'));await navigator.clipboard.writeText(reportText());setActionState({status:'copied'});}catch(error){setActionState({status:'error',error:error&&error.message?error.message:String(error)});}}var inventory=card([cardDirty?h('p',{className:'vr-hint',role:'status'},tx('以下为已生效设置；未保存的修改不计入诊断。','Diagnostics reflect active settings, not unsaved edits.')):null].concat(rows.map(function(row){return diagnosticValue(row[0],row[1]);}),[freeFallbackCapacity()]));return h(React.Fragment,null,card([h('div',{className:'vr-ia-actions',key:'actions'},local?h('button',{type:'button',className:'vr-btn',disabled:testState.status==='running',onClick:function(){void runTestConnection();}},testState.status==='done'?tx('重新测试连接','Retest connection'):tx('测试连接','Test connection')):null,h('button',{type:'button',className:'vr-btn',disabled:catalog.status==='loading'||caps.status==='loading',onClick:function(){invalidateCatalog();}},catalog.status==='loading'||caps.status==='loading'?tx('检测中…','Checking…'):tx('重新检测模型','Re-detect models')),local?h('button',{type:'button',className:'vr-btn',disabled:actionState.status==='running',onClick:function(){void openLogs();}},actionState.status==='running'?tx('正在打开…','Opening…'):tx('打开日志文件夹','Open logs folder')):null,h('button',{type:'button',className:'vr-btn',onClick:function(){void copyReport();}},tx('复制诊断信息','Copy diagnostics'))),catalog.status==='error'||caps.status==='error'?h('p',{className:'vr-failed',role:'status'},tx('模型目录或能力信息读取失败，请重新检测模型。','Model catalog or capability data could not be read; re-detect models.')):null,catalogFailureNotice(),h('details',{className:'vr-ia-diagnostic-report'},h('summary',{className:'vr-settings-disclosure'},tx('查看诊断信息','View diagnostic report')),h('textarea',{className:'vr-input',readOnly:true,value:reportText(),rows:8,'aria-label':tx('诊断报告','Diagnostic report')})),actionState.status==='logs-opened'?h('p',{className:'vr-hint',role:'status'},tx('日志文件夹已打开','Log folder opened')):null,h('p',{className:'vr-hint',key:'support'},supportText()),testState.status==='done'&&testState.result&&testState.result.ok!==true?h('p',{className:'vr-failed',key:'testerr'},String(testState.result.error||tx('连接测试失败','Connection test failed'))):null,hostOwnedDeepSeekNotice(),actionState.status==='error'?h('p',{className:'vr-failed',key:'aerr'},String(actionState.error||'unknown')):null]),inventory,updatePanel());}

      var pages=[
        ['strategy',tx('识图方式','Vision mode'),tx('选择如何理解图片','Choose how to understand images')],
        ['general',tx('识图模型','Vision models'),tx('管理模型与基础顺序','Manage models and baseline order')],
        ['local',tx('OCR 与设备','OCR & device'),tx('文字识别和桌面截图','Text recognition and desktop capture')],
        ['advanced',tx('高级设置','Advanced settings'),tx('性能、模型范围、网络与兼容设置','Performance, model scope, network, and compatibility')],
        ['diagnostics',tx('诊断','Diagnostics'),tx('连接、模型目录、日志和版本检查','Connection, model catalog, logs, and updates')]
      ];
      function closeLocalEditor(keep){var original=localEditorDraftRef.current;localEditorDraftRef.current=null;if(!keep&&original){setDrafts(function(previous){var next=Object.assign({},previous);['localOllama','localLmStudio'].forEach(function(key){if(hasOwn(original,key))next[key]=original[key];else delete next[key];});return next;});}setCardsOpen(function(previous){return Object.assign({},previous,{localModels:false,localKey:undefined,localAdding:false});});}
      function homeActions(){return {local:function(key,adding){if(!localEditorDraftRef.current)localEditorDraftRef.current=Object.assign({},drafts);var isNew=adding===true&&obj(value(key,{})).enabled!==true;setCardsOpen(function(previous){return Object.assign({},previous,{localModels:true,localKey:key,localAdding:isNew,picker:false,pickerIndex:undefined});});},closeLocal:closeLocalEditor,pick:function(index){setPicked(undefined);setModelNavigationHint(undefined);setModelSearch('');setSaveState({status:'idle'});pickerRestoreFocus.current=true;setCardsOpen(function(previous){return Object.assign({},previous,{picker:true,pickerIndex:index,localModels:false,localKey:undefined});});},closePicker:function(restore){pickerRestoreFocus.current=restore!==false;setCardsOpen(function(previous){return Object.assign({},previous,{picker:false,pickerIndex:undefined});});},pickerOpen:cardsOpen.picker===true,pickerIndex:cardsOpen.pickerIndex,localOpen:cardsOpen.localModels===true,localKey:cardsOpen.localKey,localAdding:cardsOpen.localAdding===true};}
      function pageContent(id,opened){return id==='strategy'?strategyPage():id==='local'?localPageContent():id==='advanced'?advancedPage():id==='diagnostics'?diagnosticsPage():generalPage(opened);}
      function toggleCard(id){setCardsOpen(function(previous){var next=Object.assign({},previous);if(next[id]===true)delete next[id];else next[id]=true;return next;});}
      function chevron(opened){return h('svg',{className:'vr-ia-chevron'+(opened?' vr-ia-chevron-open':''),width:14,height:14,viewBox:'0 0 14 14',fill:'none','aria-hidden':'true'},h('path',{d:'M11.8486 5.5L11.4238 5.92383L8.69727 8.65137C8.44157 8.90706 8.21562 9.13382 8.01172 9.29785C7.79912 9.46883 7.55595 9.61756 7.25 9.66602C7.08435 9.69222 6.91565 9.69222 6.75 9.66602C6.44405 9.61756 6.20088 9.46883 5.98828 9.29785C5.78438 9.13382 5.55843 8.90706 5.30273 8.65137L2.57617 5.92383L2.15137 5.5L3 4.65137L3.42383 5.07617L6.15137 7.80273C6.42595 8.07732 6.59876 8.24849 6.74023 8.3623C6.87291 8.46904 6.92272 8.47813 6.9375 8.48047C6.97895 8.48703 7.02105 8.48703 7.0625 8.48047C7.07728 8.47813 7.12709 8.46904 7.25977 8.3623C7.40124 8.24849 7.57405 8.07732 7.84863 7.80273L10.5762 5.07617L11 4.65137L11.8486 5.5Z',fill:'currentColor'}));}
      function sectionIcon(id){
        var paths={local:['M8 3H4v4 M16 3h4v4 M20 17v4h-4 M8 21H4v-4 M8 12h8 M12 8v8'],advanced:['M3 6h18 M3 12h18 M3 18h18','M8 4v4 M16 10v4 M10 16v4'],diagnostics:['M2 12h4l3-8 5 16 3-8h5'],vision:['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z','M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z']};
        if(!paths[id])return null;
        return h('svg',{className:'vr-ia-section-icon',viewBox:'0 0 24 24',width:20,height:20,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},paths[id].map(function(d,i){return h('path',{key:i,d:d});}));
      }
      function pageCard(item){
        var id=item[0],fixed=id==='strategy'||id==='general',opened=id==='strategy'||!!(cardsOpen&&cardsOpen[id]===true),pending=pageDirty(id);
        return h('li',{className:'vr-ia-plugin-card'+(opened?' vr-ia-plugin-card-open':''),key:id,'data-vr-settings-card':id},
          h('div',{className:'vr-ia-section-toolbar'},h(fixed?'div':'button',fixed?{className:'vr-ia-plugin-card-header vr-ia-fixed-header','aria-expanded':id==='strategy'?true:undefined}:{type:'button',className:'vr-ia-plugin-card-header','aria-expanded':opened,'aria-label':(opened?tx('收起：','Collapse: '):tx('展开：','Expand: '))+(id==='general'?tx('模型与会话选项','Model and session options'):item[1]),onClick:function(){toggleCard(id);}},
            sectionIcon(id),h('span',{className:'vr-ia-plugin-card-headtext'},
              h('span',{className:'vr-ia-plugin-card-name'},item[1]),
              id==='general'||id==='strategy'||!opened?null:h('span',{className:'vr-ia-plugin-card-description'},item[2])
            ),
            pending?h('span',{className:'vr-ia-pending'},tx('未保存','Unsaved')):null,
            fixed?null:chevron(opened)
          ),id==='general'?homeAddMenu(homeActions()):null),
          (opened||id==='general')?h('div',{className:'vr-ia-plugin-card-body'},
            snapshot.writable!==true?h('p',{className:'vr-ia-card-readonly',role:'status'},tx('当前设置提供方只读。','The current settings provider is read-only.')):null,
            pageContent(id,opened)
          ):null
        );
      }
      function pageFooter(item){
        var id=item[0],pending=pageDirty(id),cardValid=pageValid(id);
        var pageState=saveState&&((saveState.page===undefined)||saveState.page===id)?saveState:{status:'idle'};
        return (id==='diagnostics'||(!pending&&pageState.status!=='error'&&pageState.status!=='saving'))?null:h('div',{className:'vr-ia-card-footer',key:id,'data-vr-save-page':id},
              h('strong',{className:'vr-ia-save-section'},item[1]),
              pageState.status==='error'?h('p',{className:'vr-failed',role:'status'},tx('保存失败：','Save failed: ')+String(pageState.error||'unknown'))
                :pending?h('span',{className:cardValid?'vr-hint':'vr-failed'},cardValid?tx('有未保存的修改','Unsaved changes'):tx('当前卡片有设置值不完整或超出允许范围','This card has incomplete or out-of-range settings'))
                :h('span',{className:'vr-hint'},pageState.status==='saved'?tx('已保存','Saved'):''),
              h('div',{className:'vr-ia-save-actions'},
                pending?h('button',{type:'button',className:'vr-btn vr-ia-discard',disabled:!pending||saving,onClick:function(){discardPage(id);}},tx('放弃','Discard')):null,
                pending?h('button',{type:'button',className:'vr-btn vr-btn-save vr-ia-save',disabled:!pending||!cardValid||!writable||saving,onClick:function(){void savePage(id);}},pageState.status==='saving'?tx('保存中…','Saving…'):tx('保存','Save')):null
              )
            );
      }
      function saveDock(){
        var rows=pages.map(pageFooter).filter(Boolean);
        return rows.length?h('div',{className:'vr-ia-save-dock','data-vr-settings-save-dock':'1','aria-label':tx('设置修改','Settings changes')},rows):null;
      }
      function replayGuide(){
        if(cardDirty||typeof helpers.startVisionSettingsGuide!=='function')return;
        setCardsOpen({});
        try{
          if(typeof document!=='undefined'&&document&&typeof document.dispatchEvent==='function'&&typeof KeyboardEvent==='function'){
            document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
          }
        }catch(_){}
        var start=function(){if(typeof helpers.showVisionOnboarding==='function')helpers.showVisionOnboarding();else helpers.startVisionSettingsGuide();};
        if(typeof window!=='undefined'&&window&&typeof window.requestAnimationFrame==='function')window.requestAnimationFrame(start);
        else start();
      }
      return h('div',{className:'vr-settings-ia-root','data-vr-settings-ia':'1','data-vr-dirty':cardDirty?'1':'0','data-vr-invalid':valid?'0':'1'},
        h('div',{className:'vr-ia-page-head'},
          h('div',null,
            h('h2',{className:'vr-ia-page-title'},sectionIcon('vision'),'Vision Router')
          ),
          h('button',{type:'button',className:'vr-btn vr-ia-guide-button',title:cardDirty?tx('请先保存或放弃当前修改','Save or discard current changes first'):'',disabled:cardDirty||typeof helpers.startVisionSettingsGuide!=='function',onClick:replayGuide},tx('新手引导','Beginner guide'))
        ),
        actionState.status==='modal-error'?h('div',{role:'alert',className:'vr-ia-toggle-row vr-modal-error'},h('p',{className:'vr-failed'},tx('无法打开安全的设置弹窗，未执行操作。请关闭并重新打开设置后重试。','Could not open a modal safely. No action was performed. Reopen Settings and retry.')),h('button',{type:'button',className:'vr-btn',onClick:clearModalFailure},tx('关闭提示','Dismiss'))):null,
        h('ul',{className:'vr-ia-card-list'},pages.map(pageCard)),
        saveDock(),
        benchmarkDialog(),
        actionState.status==='copied'?h('div',{className:'vr-ia-toast'},tx('诊断信息已复制','Diagnostics copied')):null
      );
    };
  }


  return makeComponent(React, helpers)
}

function onboardingKeyboard(getDialog,getTitle,escape){
    var previous=document.activeElement;
    return {handler:function(event){
      var dialog=getDialog(),title=getTitle();
      if(!dialog||!dialog.isConnected)return;
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();escape();return;}
      if(event.key!=='Tab')return;
      var controls=Array.from(dialog.querySelectorAll('button:not(:disabled)')).filter(function(el){return el.getClientRects().length>0;}),first=controls[0],last=controls[controls.length-1],active=document.activeElement;
      if(!first){event.preventDefault();title.focus();return;}
      if(!dialog.contains(active)||(event.shiftKey&&(active===first||active===title))||(!event.shiftKey&&active===last)){event.preventDefault();(event.shiftKey?last:first).focus();}
    },restore:function(){if(previous&&previous.isConnected&&typeof previous.focus==='function'){try{previous.focus({preventScroll:true});}catch(_){}}}};
  }
  return { createSettingsComponent, patchSettingsCopy, createLiveCatalogOwner, settingsSectionOrder, onboardingKeyboard, openSettingsModal }
  },
})
