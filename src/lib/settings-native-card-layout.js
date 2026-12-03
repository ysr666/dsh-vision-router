import { SETTINGS_IA_CLIENT_PRELUDE } from './settings-ia-client-prelude.js'

const CARD_MARK = 'data-vision-router-settings-native-cards'

function replaceRequired(source, from, to, label) {
  if (!source.includes(from)) {
    throw new Error(`settings native-card transform anchor missing: ${label}`)
  }
  return source.replace(from, to)
}

/**
 * Keep Settings 2.0's data/validation implementation intact while replacing
 * only its presentation shell with DSH's disclosure-card interaction model.
 *
 * The transform is deliberately exact-anchor based: if the IA implementation
 * changes, tests fail instead of silently shipping a half-applied UI patch.
 */
export function transformSettingsIaToNativeCards(source = SETTINGS_IA_CLIENT_PRELUDE) {
  let next = String(source)

  next = replaceRequired(
    next,
    "      var pagePair=React.useState('general'),page=pagePair[0],setPage=pagePair[1];",
    `      var cardsPair=React.useState({strategy:true}),cardsOpen=cardsPair[0],setCardsOpen=cardsPair[1];
      var pickerRestoreFocus=React.useRef(true);
      var dataCardsOpen=!!(cardsOpen.general||cardsOpen.advanced||cardsOpen.diagnostics||cardsOpen.picker);
      React.useEffect(function(){
        if(!cardsOpen.picker||typeof document==='undefined')return;
        pickerRestoreFocus.current=true;
        var dialog=document.querySelector('[data-vr-model-picker]');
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
        try{
          if(typeof dialog.showModal==='function'&&!dialog.open)dialog.showModal();
          else if(!dialog.open)dialog.setAttribute('open','');
          dialog.addEventListener('keydown',stopHostEscape);
          var search=dialog.querySelector('[data-vr-model-search]');
          if(search)search.focus();
        }catch(_){dialog.setAttribute('open','');}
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
              var candidates=Array.prototype.slice.call(document.querySelectorAll('[data-vr-home-add-dsh]'));
              var target=candidates.find(function(node){return node.isConnected&&!node.disabled&&node.getClientRects().length>0;});
              if(!target){
                var summary=document.querySelector('[data-vr-home-add-model]');
                target=summary&&summary.isConnected&&summary.getClientRects().length>0?summary:previous;
              }
              if(target&&target.isConnected&&typeof target.focus==='function')target.focus({preventScroll:true});
            }catch(_){}
          };
          if(typeof requestAnimationFrame==='function')requestAnimationFrame(restore);
          else setTimeout(restore,0);
        };
      },[cardsOpen.picker]);
      React.useEffect(function(){if(typeof document==='undefined'||!cardsOpen.general||!Number.isInteger(cardsOpen.editIndex))return;var row=document.querySelector('#vr-vision-backend-chain [data-vr-edit-row="'+cardsOpen.editIndex+'"]');if(!row)return;try{row.scrollIntoView({block:'nearest'});var input=row.querySelector('select:not(:disabled),input:not(:disabled)');if(input)input.focus({preventScroll:true});}catch(_){}},[cardsOpen.general,cardsOpen.editIndex,cardsOpen.editNonce]);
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
            setCardsOpen(function(previous){return Object.assign({},previous,{general:true,picker:service===1,pickerIndex:undefined,localModels:service===2,localKey:undefined});});
          }catch(_){}
        }
        if(typeof window!=='undefined'&&typeof window.addEventListener==='function')window.addEventListener(eventName,syncGuide);
        syncGuide();
        return function(){if(typeof window!=='undefined'&&typeof window.removeEventListener==='function')window.removeEventListener(eventName,syncGuide);};
      },[]);`,
    'card-local disclosure state',
  )

  next = replaceRequired(
    next,
    "      React.useEffect(function(){var disposed=false,stops=[];function refresh(){if(!disposed)invalidateCatalog();}void loadCatalog();void loadCapabilities(false);try{if(typeof helpers.subscribeCatalogInvalidations==='function')stops.push(helpers.subscribeCatalogInvalidations(props&&props.remote,refresh));else if(props&&props.remote&&typeof props.remote.$on==='function'){stops.push(props.remote.$on('llm/adapters-updated',refresh));stops.push(props.remote.$on('settings/document-updated',refresh));stops.push(props.remote.$on('credentials/updated',refresh));}}catch(_){}try{if(props&&typeof props.subscribeConnectionReset==='function')stops.push(props.subscribeConnectionReset(refresh));}catch(_){}return function(){disposed=true;catalogGen.current+=1;capsGen.current+=1;stops.forEach(function(stop){try{if(typeof stop==='function')stop();}catch(_){}});};},[props&&props.getConnection,props&&props.remote,props&&props.subscribeConnectionReset]);",
    `      React.useEffect(function(){
        if(!dataCardsOpen)return function(){};
        var disposed=false,stops=[];
        function refresh(){if(!disposed)invalidateCatalog();}
        void loadCatalog();
        void loadCapabilities(false);
        try{
          if(typeof helpers.subscribeCatalogInvalidations==='function')stops.push(helpers.subscribeCatalogInvalidations(props&&props.remote,refresh));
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
      },[dataCardsOpen,props&&props.getConnection,props&&props.remote,props&&props.subscribeConnectionReset]);`,
    'lazy catalog lifecycle',
  )

  // The guide's final step is a completion callout inside the General card's
  // chain editor. The page-based prelude never rendered one, so the native
  // card composition must carry it: without it the walkthrough ends by
  // silently dropping its floating prompt, the guide state stays stuck at
  // step 2 (re-opening General on every Settings mount), and a first-run
  // install never records onboarding-seen through the guide.
  next = replaceRequired(
    next,
    "card([h('div',{className:'vr-field',id:'vr-vision-backend-chain','data-vr-guide-target':'vision-backend',key:'chain'},",
    `card([(typeof helpers.readVisionGuideStep==='function'&&helpers.readVisionGuideStep()==='step2')?h('div',{className:'vr-guide-callout',key:'guide-callout'},h('div',{className:'vr-guide-callout-title'},tx('第 2 步 · 准备开始识图','Step 2 · Ready to try vision')),h('p',{className:'vr-guide-callout-body'},tx('添加你自己的模型或连接本地模型。免费服务可保留，但图片和提示词可能发送到云端。保存所需设置后，可以选做测评，再回到聊天体验识图。','Add your own models or connect local models. You may keep the free service, but images and prompts may go to the cloud. Save desired changes, optionally test models, then try vision in chat.')),configured.length+localModels.length?h('div',{className:'vr-ia-guide-models'},h('strong',null,tx('可选：了解已配置模型的能力','Optional: test configured models')),h('p',{className:'vr-hint'},tx('每个模型约 6 次请求，云端可能产生费用。不测也可以继续。','About 6 requests per model; cloud usage may incur costs. You can continue without testing.')),configured.concat(localModels).filter(function(row){return splitChain(saved.providers).users.concat(localModels).some(function(old){return old.provider===row.provider&&old.model===row.model;});}).map(function(row){return h('button',{type:'button',className:'vr-btn',key:row.provider+'/'+row.model,disabled:cardDirty||saving,onClick:function(){openModelOffer(row);}},row.model+' · '+tx('测评','Test'));})):null,h('button',{type:'button',className:'vr-btn vr-btn-save',disabled:cardDirty||saving,onClick:function(){if(cardDirty||saving)return;try{if(typeof helpers.continueVisionSettingsGuide==='function'){if(helpers.continueVisionSettingsGuide()!==true)return;}else if(typeof helpers.finishVisionSettingsGuide==='function')helpers.finishVisionSettingsGuide({complete:true});}catch(_){}setSaveState(function(previous){return Object.assign({},previous);});}},tx('继续体验识图','Try vision in chat'))):null,h('div',{className:'vr-field',id:'vr-vision-backend-chain','data-vr-guide-target':'vision-backend',key:'chain'},`,
    'guide completion callout',
  )

  next = replaceRequired(
    next,
    "      var valid=validChain(chainRows())&&validWrapperRows(wrapperRows())&&validGuidance(guidanceRows())&&invalidKeys.length===0;",
    `      var valid=validChain(chainRows())&&validWrapperRows(wrapperRows())&&validGuidance(guidanceRows())&&invalidKeys.length===0;
      var pageKeys={
        general:new Set(['providers','localOnlyVision','freeFallback','routingMode','localOllama','localLmStudio']),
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
          var offeredNewModels=afterLanded(items,outcome.landedFields||[]);
          if(outcome.failed){
            reportFailures(outcome.failures);
            setSaveState({status:'error',page:id,error:tx('部分配置没有写入，未写入的修改已保留。','Some settings were not written; unwritten changes were kept.'),failures:outcome.failures});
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
      }`,
    'per-card save model',
  )

  next = replaceRequired(
    next,
    "async function resetField(key){if(!scope||typeof scope.unset!=='function'||!writable||saving)return;",
    "async function resetField(key){if(cardDirty||!scope||typeof scope.unset!=='function'||!writable||saving)return;",
    'reset transaction guard',
  )

  next = replaceRequired(
    next,
    "h('button',{type:'button',className:'vr-reset',disabled:!writable||saving,onClick:function(){void resetField(key);}},tx('恢复默认','Reset'))",
    "h('button',{type:'button',className:'vr-reset',disabled:cardDirty||!writable||saving,onClick:function(){void resetField(key);}},tx('恢复默认','Reset'))",
    'reset affordance guard',
  )

  next = replaceRequired(
    next,
    "function card(children){return h('div',{className:'vr-card vr-card-open vr-ia-card'},h('div',{className:'vr-body',style:{borderTop:0}},children));}",
    "function card(children){return h('div',{className:'vr-ia-subcard'},children);}",
    'inner card chrome',
  )

  const oldRender = `      var pages=[['general',tx('常规','General')],['strategy',tx('识图策略','Vision strategy')],['local',tx('本地与设备','Local & device')],['advanced',tx('高级','Advanced')],['diagnostics',tx('诊断','Diagnostics')]];
      var content=page==='strategy'?strategyPage():page==='local'?localPageContent():page==='advanced'?advancedPage():page==='diagnostics'?diagnosticsPage():generalPage();
      return h('div',{className:'vr-settings-ia-root','data-vr-settings-ia':'1'},snapshot.writable!==true?h('div',{className:'vr-ia-readonly'},tx('当前设置提供方只读。','The current settings provider is read-only.')):null,h('div',{className:'vr-ia-shell'},h('nav',{className:'vr-ia-nav','aria-label':tx('Vision Router 设置分类','Vision Router settings categories')},pages.map(function(item){return h('button',{type:'button',key:item[0],className:'vr-ia-nav-item'+(page===item[0]?' vr-ia-nav-active':''),onClick:function(){setPage(item[0]);}},item[1]);})),h('main',{className:'vr-ia-main'},content)),dirty?h('div',{className:'vr-ia-savebar'},h('span',{className:valid?'vr-hint':'vr-failed'},valid?tx('有未保存的修改','Unsaved changes'):tx('有设置值不完整或超出允许范围','Some settings are incomplete or outside the allowed range')),h('div',{className:'vr-ia-save-actions'},h('button',{type:'button',className:'vr-btn',disabled:saving,onClick:discard},tx('放弃','Discard')),h('button',{type:'button',className:'vr-btn vr-btn-save',disabled:!valid||!writable||saving,onClick:function(){void save();}},saving?tx('保存中…','Saving…'):tx('保存','Save')))):saveState.status==='saved'?h('div',{className:'vr-ia-toast'},tx('已保存','Saved')):saveState.status==='error'?h('div',{className:'vr-ia-toast vr-failed'},tx('保存失败：','Save failed: ')+String(saveState.error||'unknown')):actionState.status==='copied'?h('div',{className:'vr-ia-toast'},tx('诊断信息已复制','Diagnostics copied')):null);`

  const newRender = `      var pages=[
        ['strategy',tx('识图方式','Vision mode'),tx('选择如何理解图片','Choose how to understand images')],
        ['general',tx('识图模型','Vision models'),tx('管理模型与基础顺序','Manage models and baseline order')],
        ['local',tx('OCR 与设备','OCR & device'),tx('文字识别和桌面截图','Text recognition and desktop capture')],
        ['advanced',tx('高级设置','Advanced settings'),tx('性能、模型范围、网络与兼容设置','Performance, model scope, network, and compatibility')],
        ['diagnostics',tx('诊断','Diagnostics'),tx('连接、模型目录、日志和版本检查','Connection, model catalog, logs, and updates')]
      ];
      function homeActions(){return {edit:function(index){setCardsOpen(function(previous){return Object.assign({},previous,{general:true,localModels:false,editIndex:index,editNonce:(previous.editNonce||0)+1});});},local:function(key){setCardsOpen(function(previous){return Object.assign({},previous,{localModels:true,localKey:key});});},closeLocal:function(){setCardsOpen(function(previous){return Object.assign({},previous,{localModels:false,localKey:undefined});});},pick:function(index){pickerRestoreFocus.current=true;setCardsOpen(function(previous){return Object.assign({},previous,{picker:true,pickerIndex:index});});},closePicker:function(restore){pickerRestoreFocus.current=restore!==false;setCardsOpen(function(previous){return Object.assign({},previous,{picker:false,pickerIndex:undefined});});},pickerOpen:cardsOpen.picker===true,pickerIndex:cardsOpen.pickerIndex,localOpen:cardsOpen.localModels===true,localKey:cardsOpen.localKey,editIndex:cardsOpen.editIndex};}
      function pageContent(id,opened){return id==='strategy'?strategyPage():id==='local'?localPageContent(false):id==='advanced'?advancedPage():id==='diagnostics'?diagnosticsPage():generalPage(!opened,homeActions());}
      function toggleCard(id){setCardsOpen(function(previous){var next=Object.assign({},previous);if(next[id]===true)delete next[id];else next[id]=true;return next;});}
      function chevron(opened){return h('svg',{className:'vr-ia-chevron'+(opened?' vr-ia-chevron-open':''),width:14,height:14,viewBox:'0 0 14 14',fill:'none','aria-hidden':'true'},h('path',{d:'M11.8486 5.5L11.4238 5.92383L8.69727 8.65137C8.44157 8.90706 8.21562 9.13382 8.01172 9.29785C7.79912 9.46883 7.55595 9.61756 7.25 9.66602C7.08435 9.69222 6.91565 9.69222 6.75 9.66602C6.44405 9.61756 6.20088 9.46883 5.98828 9.29785C5.78438 9.13382 5.55843 8.90706 5.30273 8.65137L2.57617 5.92383L2.15137 5.5L3 4.65137L3.42383 5.07617L6.15137 7.80273C6.42595 8.07732 6.59876 8.24849 6.74023 8.3623C6.87291 8.46904 6.92272 8.47813 6.9375 8.48047C6.97895 8.48703 7.02105 8.48703 7.0625 8.48047C7.07728 8.47813 7.12709 8.46904 7.25977 8.3623C7.40124 8.24849 7.57405 8.07732 7.84863 7.80273L10.5762 5.07617L11 4.65137L11.8486 5.5Z',fill:'currentColor'}));}
      function sectionIcon(id){
        var paths={local:['M8 3H4v4 M16 3h4v4 M20 17v4h-4 M8 21H4v-4 M8 12h8 M12 8v8'],advanced:['M3 6h18 M3 12h18 M3 18h18','M8 4v4 M16 10v4 M10 16v4'],diagnostics:['M2 12h4l3-8 5 16 3-8h5'],vision:['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z','M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z']};
        if(!paths[id])return null;
        return h('svg',{className:'vr-ia-section-icon',viewBox:'0 0 24 24',width:20,height:20,fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},paths[id].map(function(d,i){return h('path',{key:i,d:d});}));
      }
      function pageCard(item){
        var id=item[0],fixed=id==='strategy',opened=fixed||!!(cardsOpen&&cardsOpen[id]===true),pending=pageDirty(id),cardValid=pageValid(id);
        var pageState=saveState&&((saveState.page===undefined)||saveState.page===id)?saveState:{status:'idle'};
        return h('li',{className:'vr-ia-plugin-card'+(opened?' vr-ia-plugin-card-open':''),key:id,'data-vr-settings-card':id},
          h('div',{className:'vr-ia-section-toolbar'},h(fixed?'div':'button',fixed?{className:'vr-ia-plugin-card-header vr-ia-fixed-header','aria-expanded':true}:{type:'button',className:'vr-ia-plugin-card-header','aria-expanded':opened,'aria-label':(opened?tx('收起：','Collapse: '):tx('展开：','Expand: '))+item[1],onClick:function(){toggleCard(id);}},
            sectionIcon(id),h('span',{className:'vr-ia-plugin-card-headtext'},
              h('span',{className:'vr-ia-plugin-card-name'},item[1]),
              id==='general'||id==='strategy'||!opened?null:h('span',{className:'vr-ia-plugin-card-description'},item[2])
            ),
            pending?h('span',{className:'vr-ia-pending'},tx('未保存','Unsaved')):null,
            fixed?null:chevron(opened)
          ),id==='general'?homeAddMenu(homeActions()):null),
          (opened||id==='general')?h('div',{className:'vr-ia-plugin-card-body'},
            snapshot.writable!==true?h('p',{className:'vr-ia-card-readonly',role:'status'},tx('当前设置提供方只读。','The current settings provider is read-only.')):null,
            pageContent(id,opened),
            (id==='diagnostics'||(!pending&&pageState.status==='idle'))?null:h('div',{className:'vr-ia-card-footer'},
              pageState.status==='error'?h('p',{className:'vr-failed',role:'status'},tx('保存失败：','Save failed: ')+String(pageState.error||'unknown'))
                :pending?h('span',{className:cardValid?'vr-hint':'vr-failed'},cardValid?tx('有未保存的修改','Unsaved changes'):tx('当前卡片有设置值不完整或超出允许范围','This card has incomplete or out-of-range settings'))
                :h('span',{className:'vr-hint'},pageState.status==='saved'?tx('已保存','Saved'):''),
              h('div',{className:'vr-ia-save-actions'},
                pending?h('button',{type:'button',className:'vr-btn vr-ia-discard',disabled:!pending||saving,onClick:function(){discardPage(id);}},tx('放弃','Discard')):null,
                pending?h('button',{type:'button',className:'vr-btn vr-btn-save vr-ia-save',disabled:!pending||!cardValid||!writable||saving,onClick:function(){void savePage(id);}},pageState.status==='saving'?tx('保存中…','Saving…'):tx('保存','Save')):null
              )
            )
          ):null
        );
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
        h('ul',{className:'vr-ia-card-list'},pages.map(pageCard)),
        actionState.status==='copied'?h('div',{className:'vr-ia-toast'},tx('诊断信息已复制','Diagnostics copied')):null
      );`

  next = replaceRequired(next, oldRender, newRender, 'settings card list')

  return next
}

export const SETTINGS_NATIVE_CARD_IA_PRELUDE = transformSettingsIaToNativeCards()

export const SETTINGS_NATIVE_CARD_STYLE = String.raw`
.vr-settings-ia-root{width:100%;min-width:0;color:var(--dsw-alias-label-primary)}
.vr-ia-page-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin:0 0 10px}
.vr-ia-page-title{margin:0 0 4px;font-size:20px;color:var(--dsw-alias-label-primary)}
.vr-ia-guide-button{flex:0 0 auto}
.vr-ia-card-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.vr-ia-plugin-card{list-style:none;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-3);transition:border-color .16s,background .16s}
.vr-ia-plugin-card:hover{border-color:var(--dsw-alias-label-dimmed)}
.vr-ia-plugin-card-open{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-label-dimmed)}
.vr-ia-plugin-card-header{width:100%;box-sizing:border-box;appearance:none;border:0;background:none;font:inherit;color:inherit;text-align:left;cursor:pointer;display:flex;align-items:center;gap:10px;padding:11px 14px;border-radius:12px}
.vr-ia-fixed-header{cursor:default!important}.vr-ia-fixed-header:hover{background:transparent!important}
.vr-ia-plugin-card-header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.vr-ia-plugin-card-headtext{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.vr-ia-plugin-card-name{font-size:15px;font-weight:600;line-height:1.4;color:var(--dsw-alias-label-primary)}
.vr-ia-plugin-card-description{font-size:13px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.vr-ia-pending{flex:none;border-radius:999px;padding:1px 8px;font-size:11px;line-height:17px;font-weight:500;white-space:nowrap;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary)}
.vr-ia-chevron{flex:none;color:var(--dsw-alias-label-tertiary);transition:transform .16s}
.vr-ia-chevron-open{transform:rotate(180deg)}
.vr-ia-plugin-card-body{border-top:1px solid var(--dsw-alias-border-l2);margin:0 14px;padding-bottom:6px;min-width:0}.vr-ia-plugin-card[data-vr-settings-card="strategy"] .vr-ia-plugin-card-body{border-top:0}.vr-ia-plugin-card[data-vr-settings-card="strategy"] .vr-ia-plugin-card-description{display:none}
.vr-ia-card-readonly{margin:12px 0 0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.vr-ia-section-head{display:none}
.vr-ia-subcard{padding:8px 0}
.vr-ia-subcard+.vr-ia-subcard{border-top:1px solid var(--dsw-alias-border-l2)}
.vr-ia-card-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 0 4px;border-top:1px solid var(--dsw-alias-border-l2)}
.vr-ia-card-footer>.vr-hint,.vr-ia-card-footer>.vr-failed{flex:1;min-width:0;margin:0}
.vr-ia-card-footer .vr-btn{padding:5px 14px}
.vr-ia-discard{border-color:var(--dsw-alias-border-l2);background:none;color:var(--dsw-alias-label-secondary)}
.vr-ia-discard:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-dimmed)}
.vr-ia-save{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-3);border-color:transparent}
.vr-guide-callout{margin:2px 0 12px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:11px;background:var(--dsw-alias-bg-layer-3)}
.vr-ia-guide-models{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.vr-ia-guide-models>strong,.vr-ia-guide-models>p{flex-basis:100%;margin:0}.vr-ia-guide-models>button{max-width:100%;overflow-wrap:anywhere;white-space:normal}
.vr-guide-callout-title{margin:0 0 6px;font-size:14px;font-weight:650;color:var(--dsw-alias-label-primary)}
.vr-guide-callout-body{margin:0 0 10px;font-size:12.5px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.vr-ia-toggle-row,.vr-ia-backend-head,.vr-ia-diag-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:10px 0}
.vr-ia-diag-row+.vr-ia-diag-row,.vr-ia-toggle-row+.vr-ia-toggle-row{border-top:1px solid var(--dsw-alias-border-l2)}
.vr-ia-grow{min-width:0;flex:1}
.vr-ia-status strong{font-size:15px}
.vr-ia-model-summary{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:12px;margin:6px 0;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-3)}
.vr-ia-model-summary .vr-ia-grow{flex:1 1 140px}.vr-ia-model-summary .vr-btn{flex:none;white-space:nowrap}.vr-ia-model-summary:has([data-vr-capability-control]) .vr-ia-model-test{display:none}
.vr-onboarding-dialog>.vr-onboarding-text:first-child{font-size:11px;font-weight:600;letter-spacing:.06em;padding:0 0 10px;border-bottom:2px solid var(--vr-solid-line);position:relative}.vr-onboarding-dialog>.vr-onboarding-text:first-child:after{content:"";position:absolute;height:2px;bottom:-2px;left:0;width:var(--vr-page-progress,25%);background:var(--vr-ux-accent);border-radius:4px}
.vr-onboarding-dialog[data-vr-onboarding-page="2"]{--vr-page-progress:50%}.vr-onboarding-dialog[data-vr-onboarding-page="3"]{--vr-page-progress:75%}.vr-onboarding-dialog[data-vr-onboarding-page="4"]{--vr-page-progress:100%}
.vr-onboarding-dialog .vr-onboarding-title{font-size:22px;line-height:1.35}.vr-onboarding-dialog .vr-onboarding-text{font-size:13px;line-height:1.6}.vr-onboarding-dialog[data-vr-onboarding-page="1"] .vr-onboarding-steps,.vr-onboarding-dialog[data-vr-onboarding-page="2"] .vr-onboarding-steps{grid-template-columns:repeat(2,minmax(0,1fr))}.vr-onboarding-dialog[data-vr-onboarding-page="3"] .vr-onboarding-steps{grid-template-columns:repeat(3,minmax(0,1fr))}.vr-onboarding-dialog .vr-onboarding-actions{align-items:center}
.vr-ia-model-picker{box-sizing:border-box;width:min(520px,calc(100vw - 28px));max-height:min(620px,calc(100dvh - 32px));overflow:auto;padding:18px;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:0 18px 60px #0005}.vr-ia-model-picker:not([open]){display:none}.vr-ia-model-picker::backdrop{background:#0006}.vr-ia-picker-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:14px}.vr-ia-picker-head h3{margin:0 0 5px;font-size:18px}.vr-ia-model-picker>input{box-sizing:border-box;width:100%;margin:6px 0 10px}.vr-ia-picker-footer{display:flex;justify-content:space-between;gap:8px;margin-top:14px}.vr-ia-model-search{margin:10px 0 12px;display:grid;gap:6px}.vr-ia-model-search>input{width:100%;min-width:0;box-sizing:border-box}.vr-ia-model-search-results{display:grid;gap:4px;max-height:min(320px,44vh);overflow:auto}.vr-ia-model-search-results>.vr-btn{text-align:left;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;white-space:normal;overflow-wrap:anywhere}.vr-ia-model-search-results>.vr-btn .vr-ia-grow{display:grid;gap:3px}.vr-ia-model-search-results>.vr-btn:disabled{opacity:.55}.vr-ia-model-search-results>.vr-btn:hover{background:var(--dsw-alias-bg-module-platform)}
.vr-ia-model-summary strong{font-size:14px;line-height:1.35;overflow-wrap:anywhere}.vr-ia-model-summary p{margin:3px 0 0;overflow-wrap:anywhere}
[data-vr-home-model-list] .vr-ia-actions{margin:10px 0 2px}.vr-ia-add-model{margin-top:12px}.vr-ia-add-model>summary{cursor:pointer;font-weight:600;color:var(--dsw-alias-label-primary);padding:10px 12px;border:1px dashed var(--dsw-alias-border-l2);border-radius:12px;text-align:center;list-style:none}.vr-ia-add-model>summary::-webkit-details-marker{display:none}.vr-ia-add-model[open]>summary{border-style:solid}.vr-ia-add-model .vr-ia-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr))}.vr-ia-add-model .vr-btn{white-space:normal;text-align:left;padding:10px}
.vr-ia-privacy{padding:6px 0}.vr-ia-privacy>summary{cursor:pointer;color:var(--dsw-alias-label-secondary)}
.vr-ia-local-test{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.vr-ia-local-test>span{overflow-wrap:anywhere}
.vr-ia-chain-summary{margin:8px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary)}
.vr-ia-mode-header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
.vr-ia-mode-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.vr-ia-mode-option{display:flex;align-items:flex-start;gap:8px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:10px;cursor:pointer;min-width:0;box-sizing:border-box}
.vr-ia-mode-select{display:flex;gap:8px;align-items:flex-start;flex:1;min-width:0;cursor:pointer}.vr-ia-mode-help{position:relative;flex:none}.vr-ia-mode-help summary{list-style:none;cursor:pointer;font-size:16px;color:var(--dsw-alias-label-secondary);line-height:1.2}.vr-ia-mode-help summary::-webkit-details-marker{display:none}.vr-ia-mode-help summary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);border-radius:4px} .vr-ia-mode-help:not([open]) .vr-ia-mode-tooltip{display:none}.vr-ia-mode-tooltip{position:absolute;right:0;top:calc(100% + 6px);width:min(240px,60vw);box-sizing:border-box;padding:10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;box-shadow:0 8px 24px #0003;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.6;z-index:5;cursor:default}
.vr-ia-mode-option input{margin:3px 0 0;flex:none;accent-color:var(--dsw-alias-brand-primary)}
.vr-ia-mode-selected{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-3)}
.vr-ia-mode-option:focus-within{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.vr-ia-mode-copy{display:flex;flex-direction:column;gap:5px;min-width:0}.vr-ia-mode-copy strong{font-size:14px;line-height:1.35;overflow-wrap:anywhere}.vr-ia-mode-copy .vr-hint{margin:0;line-height:1.5}
.vr-ia-subtitle{margin:12px 0 8px;font-size:14px;color:var(--dsw-alias-label-primary)}
.vr-ia-subgrid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.vr-ia-textarea{min-height:88px;resize:vertical}
.vr-ia-field-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:5px}
.vr-ia-badges{display:flex;align-items:center;gap:6px}
.vr-ia-badge{font-size:10px;color:var(--dsw-alias-label-tertiary)}
.vr-ia-save-actions,.vr-ia-actions{display:flex;gap:8px;flex-wrap:wrap}
.vr-ia-toast{margin-top:10px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.vr-ia-dev{margin-top:12px}
.vr-ia-manual{display:flex;flex-direction:column;gap:7px;margin-top:10px}
.vr-ia-code{display:block;overflow:auto;white-space:pre;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-primary);font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:11px}
.vr-settings-ia-root .vr-chain-row{align-items:center;flex-wrap:wrap;gap:6px}.vr-settings-ia-root .vr-chain-row .vr-input{flex:1 1 135px;min-width:0;max-width:100%;text-overflow:ellipsis}.vr-settings-ia-root .vr-chain-row:focus-within{outline:1px solid var(--dsw-alias-brand-primary);outline-offset:4px;border-radius:8px}.vr-settings-ia-root .vr-btn{min-height:30px}.vr-settings-ia-root input[role="switch"]{appearance:none;flex:none;width:32px;height:19px;border-radius:999px;background:var(--dsw-alias-bg-module-platform);border:1px solid var(--dsw-alias-border-l2);position:relative;cursor:pointer;margin:2px 0}.vr-settings-ia-root input[role="switch"]:before{content:"";position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:var(--dsw-alias-label-secondary)}.vr-settings-ia-root input[role="switch"]:checked{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}.vr-settings-ia-root input[role="switch"]:checked:before{left:15px;background:var(--dsw-alias-bg-layer-3)}.vr-settings-ia-root input[role="switch"]:disabled{opacity:.5;cursor:default}.vr-settings-ia-root input[role="switch"]:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
 .vr-settings-ia-root .vr-field{margin-bottom:10px}
.vr-settings-ia-root [data-vr-model-benchmark-offer]{padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-3)}
.vr-settings-ia-root [data-vr-model-benchmark-offer] .vr-ia-field-head{flex-wrap:wrap;justify-content:flex-start}.vr-settings-ia-root [data-vr-model-benchmark-offer] .vr-ia-field-head>span{flex:1;min-width:120px;overflow-wrap:anywhere}
.vr-settings-ia-root [data-vr-strategy-expert]>summary{cursor:pointer;min-height:32px;padding:6px 0}.vr-settings-ia-root [data-vr-strategy-expert]>summary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary)}
.vr-settings-ia-root [data-vr-egress-notice]{padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px}.vr-settings-ia-root [data-vr-egress-notice] p{margin:0 0 8px;line-height:1.6}
/* Native Desktop vibrancy can make Host layer tokens translucent.
   Floating UI must use an opaque surface in both actual Host palettes. */
body{--vr-solid-panel:#fff;--vr-solid-subtle:#f4f5f7;--vr-solid-text:#202124;--vr-solid-muted:#5c626c;--vr-solid-line:#dedfe3;--vr-ux-accent:#2468c9}
body[data-ds-dark-theme]{--vr-solid-panel:#242529;--vr-solid-subtle:#303137;--vr-solid-text:#f1f2f4;--vr-solid-muted:#b2b5bf;--vr-solid-line:#41434a;--vr-ux-accent:#8bb9ff}
.vr-onboarding-dialog,.vr-guide-prompt,.vr-ia-model-picker,.vr-ia-mode-tooltip{background:var(--vr-solid-panel,#fff)!important;color:var(--vr-solid-text,#202124)!important;border-color:var(--vr-solid-line,#dedfe3)!important}
.vr-onboarding-dialog{width:min(520px,100%)!important;gap:18px!important;padding:26px!important}
.vr-onboarding-dialog .vr-onboarding-text,.vr-guide-prompt-body,.vr-ia-model-picker .vr-hint{color:var(--vr-solid-muted,#5c626c)!important}
.vr-onboarding-dialog .vr-onboarding-steps>div{border:0;background:var(--vr-solid-subtle);display:flex;flex-direction:column;align-items:center;gap:10px;justify-content:center;min-height:78px;border-radius:12px;font-weight:500}

/* Vector pictograms replace decorative Unicode glyphs in the four-page guide. */
.vr-onboarding-dialog[data-vr-onboarding-page="1"] .vr-onboarding-steps>div:first-child{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%223%22%20y%3D%223%22%20width%3D%2218%22%20height%3D%2218%22%20rx%3D%223%22%2F%3E%3Ccircle%20cx%3D%228.5%22%20cy%3D%228.5%22%20r%3D%221.5%22%2F%3E%3Cpath%20d%3D%22m21%2015-5-5L5%2021%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="1"] .vr-onboarding-steps>div:last-child{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m12%203%201.8%205.2L19%2010l-5.2%201.8L12%2017l-1.8-5.2L5%2010l5.2-1.8L12%203Z%22%2F%3E%3Cpath%20d%3D%22m19%2015%20.9%202.1L22%2018l-2.1.9L19%2021l-.9-2.1L16%2018l2.1-.9L19%2015Z%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="2"] .vr-onboarding-steps>div:first-child{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M2%2012s4-7%2010-7%2010%207%2010%207-4%207-10%207S2%2012%202%2012Z%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%223%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="2"] .vr-onboarding-steps>div:last-child{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m12%203%209%205-9%205-9-5%209-5Z%22%2F%3E%3Cpath%20d%3D%22m3%2012%209%205%209-5M3%2016l9%205%209-5%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="3"] .vr-onboarding-steps>div:nth-child(1) button{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M7%2018h11a4%204%200%200%200%200-8%206%206%200%200%200-11-1%204.5%204.5%200%200%200%200%209Z%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="3"] .vr-onboarding-steps>div:nth-child(2) button{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m12%203%209%205v8l-9%205-9-5V8l9-5Z%22%2F%3E%3Cpath%20d%3D%22m3%208%209%205%209-5m-9%205v8%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="3"] .vr-onboarding-steps>div:nth-child(3) button{--vr-onboarding-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%224%22%20y%3D%224%22%20width%3D%2216%22%20height%3D%2212%22%20rx%3D%222%22%2F%3E%3Cpath%20d%3D%22M2%2020h20l-2-4H4l-2%204Z%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button:before{content:"";display:block;flex:none;width:38px;height:38px;border-radius:10px;background-color:var(--vr-ux-accent);mask:var(--vr-onboarding-icon) center/24px 24px no-repeat}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps>div{padding:0;min-height:0;background:none}
.vr-onboarding-dialog[data-vr-onboarding-page="1"] .vr-onboarding-steps>div{padding:14px 10px;min-height:88px;background:var(--vr-solid-subtle);border:1px solid var(--vr-solid-line);border-radius:8px;text-align:center;font-size:14px;line-height:22px}
.vr-onboarding-dialog[data-vr-onboarding-page="1"] .vr-onboarding-steps>div::before{content:"";display:block;width:24px;height:24px;background:var(--vr-solid-muted);mask:var(--vr-onboarding-icon) center/20px 20px no-repeat}
.vr-onboarding-save-error:not([hidden]){margin:0;color:var(--dsw-alias-semantic-warning,#b36b27);font-size:12px;line-height:18px}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button{display:flex;flex-direction:column;align-items:center;gap:8px;justify-content:center;appearance:none;font:inherit;color:inherit;cursor:pointer;padding:12px 6px;width:100%;min-height:110px;border:1px solid var(--vr-solid-line);border-radius:12px;background:var(--vr-solid-subtle)}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button[aria-pressed="true"]{border-color:var(--vr-ux-accent);background:color-mix(in srgb,var(--vr-ux-accent) 8%,var(--vr-solid-subtle));box-shadow:inset 0 0 0 1px var(--vr-ux-accent)}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button:focus-visible{outline:2px solid var(--vr-ux-accent);outline-offset:2px}

/* Approved composer reference: attachment and access on the left,
   flexible empty middle, compact Vision / model / mic / send on the right. */
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps{grid-template-columns:auto auto minmax(8px,1fr) auto auto auto auto;align-items:center;gap:8px;padding:14px;border:1px solid var(--vr-solid-line);border-radius:16px;background:var(--vr-solid-subtle);min-width:0}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div{min-width:0;min-height:0;padding:0;border:0;border-radius:6px;background:none;display:flex;flex-direction:row;align-items:center;justify-content:center;gap:4px;white-space:nowrap;font-size:12px;line-height:1.4;font-weight:500;color:var(--vr-solid-muted)}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:first-child{grid-column:1/-1;justify-content:flex-start;align-items:flex-start;min-height:54px;white-space:normal;padding:0;text-align:left;font-size:13px;font-weight:400}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(2){grid-column:1;font-size:0}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(3){grid-column:2}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(4){grid-column:4;border:1px solid var(--vr-ux-accent);color:var(--vr-ux-accent);background:color-mix(in srgb,var(--vr-ux-accent) 12%,transparent);padding:5px 7px}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(5){grid-column:5;color:var(--vr-solid-text)}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(6){grid-column:6;font-size:0}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:last-child{grid-column:7;background:var(--vr-solid-text);color:var(--vr-solid-panel);width:26px;height:26px;box-sizing:border-box;border-radius:50%;font-size:0}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:not(:first-child):before{flex:none}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(2):before,.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(3):before,.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(4):before,.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(6):before,.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:last-child:before{content:"";width:15px;height:15px;background:currentColor;mask:var(--vr-composer-icon) center/contain no-repeat}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(2){--vr-composer-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M12%205v14M5%2012h14%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(3){--vr-composer-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M12%203%204%206v5c0%205%203%208%208%2010%205-2%208-5%208-10V6Z%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(4){--vr-composer-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M2%2012s4-7%2010-7%2010%207%2010%207-4%207-10%207S2%2012%202%2012Z%22%2F%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%223%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(6){--vr-composer-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Crect%20x%3D%229%22%20y%3D%222%22%20width%3D%226%22%20height%3D%2212%22%20rx%3D%223%22%2F%3E%3Cpath%20d%3D%22M5%2010v2a7%207%200%200%200%2014%200v-2M12%2019v3m-3%200h6%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:last-child{--vr-composer-icon:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M12%2019V5m-6%206%206-6%206%206%22%2F%3E%3C%2Fsvg%3E")}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(3):after,.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(5):after{content:"";display:block;flex:none;width:10px;height:10px;background:currentColor;mask:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22m6%209%206%206%206-6%22%2F%3E%3C%2Fsvg%3E") center/contain no-repeat}
.vr-onboarding-actions .vr-onboarding-secondary{border:0;padding:8px 10px;color:var(--vr-solid-muted)}
.vr-onboarding-actions .vr-onboarding-primary,.vr-onboarding-actions .vr-onboarding-next,.vr-guide-prompt .vr-btn-save,.vr-settings-ia-root .vr-ia-save{background:var(--vr-solid-text);color:var(--vr-solid-panel);border:0}
.vr-guide-prompt{border-radius:14px;padding:16px;transition:none}
.vr-guide-spot-ring,.vr-guide-spot-hole{box-sizing:border-box;transition:none;animation:none;box-shadow:none}
.vr-guide-spot-ring{border:1.5px solid var(--vr-ux-accent)}
.vr-guide-spot-hole{box-shadow:none}
.vr-guide-arrow[hidden]{display:none}.vr-guide-arrow::after{border-top-color:transparent;border-bottom-color:transparent}
.vr-guide-arrow-bottom::after{border-top-color:var(--vr-solid-panel)}.vr-guide-arrow-top::after{border-bottom-color:var(--vr-solid-panel)}.vr-guide-arrow-left::after{border-right-color:var(--vr-solid-panel)}.vr-guide-arrow-right::after{border-left-color:var(--vr-solid-panel)}
.vr-ia-model-picker{padding:22px;overscroll-behavior:contain}.vr-ia-model-picker::backdrop{background:#0008}
.vr-ia-model-picker input{background:var(--vr-solid-subtle);color:var(--vr-solid-text);border:1px solid var(--vr-solid-line)}
.vr-ia-model-search-results{overscroll-behavior:contain;max-height:min(320px,38vh);gap:2px}
.vr-ia-model-search-results>.vr-btn{border:0;border-radius:8px;padding:10px 12px;color:var(--vr-solid-text);background:var(--vr-solid-panel)}
.vr-ia-model-search-results>.vr-btn:hover,.vr-ia-model-search-results>.vr-btn:focus-visible{background:var(--vr-solid-subtle)}
.vr-ia-mode-help>button{appearance:none;background:none;border:0;padding:2px;color:var(--dsw-alias-label-secondary);font:inherit;font-size:0;line-height:1;width:20px;height:20px;display:grid;place-items:center;cursor:help}.vr-ia-mode-help>button:before{content:"";display:block;width:16px;height:16px;background:currentColor;mask:url("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22black%22%20stroke-width%3D%221.8%22%20stroke-linecap%3D%22round%22%3E%3Ccircle%20cx%3D%2212%22%20cy%3D%2212%22%20r%3D%229%22%2F%3E%3Cpath%20d%3D%22M12%2011v5m0-8h.01%22%2F%3E%3C%2Fsvg%3E") center/contain no-repeat}
.vr-ia-mode-help>button:focus-visible{outline:2px solid var(--vr-ux-accent);border-radius:4px}
.vr-ia-mode-help .vr-ia-mode-tooltip{display:none;top:auto;bottom:calc(100% + 6px);pointer-events:none}
.vr-ia-mode-help:hover .vr-ia-mode-tooltip,.vr-ia-mode-help:has(button:focus-visible) .vr-ia-mode-tooltip{display:block}
@media(hover:none){.vr-ia-mode-help:focus-within .vr-ia-mode-tooltip{display:block}}
.vr-ia-mode-option:focus-within{outline:none}.vr-ia-mode-option:has(input:focus-visible){outline:2px solid var(--vr-ux-accent);outline-offset:2px}
/* The native card UI already mounts collapsed editors lazily. Avoid the
   legacy offscreen-paint heuristic in this surface: its estimated intrinsic
   height can shift when a field enters the viewport in Electron. */
.vr-settings-ia-root,.vr-settings-ia-root .vr-field,.vr-settings-ia-root .vr-group,.vr-settings-ia-root .vr-ia-plugin-card,.vr-settings-ia-root .vr-ia-plugin-card-body{content-visibility:visible;contain-intrinsic-size:none}
/* DVR-only stable backing; do not change Host GPU flags or shell blur. */
.vr-settings-ia-root{background-color:var(--dsw-alias-bg-layer-2,var(--vr-solid-panel));overflow-anchor:none}
.vr-ia-plugin-card{transition:none}.vr-ia-mode-option{border-radius:10px}.vr-ia-mode-selected{border-color:var(--vr-ux-accent);box-shadow:inset 0 0 0 1px var(--vr-ux-accent)}

/* A flat task-first home instead of nesting disclosure cards in cards. */
.vr-ia-card-list{gap:0}
.vr-settings-ia-root .vr-ia-plugin-card{border:0;border-radius:0;background:transparent}
.vr-settings-ia-root .vr-ia-plugin-card+.vr-ia-plugin-card{border-top:1px solid var(--dsw-alias-border-l2);padding-top:6px;margin-top:12px}
.vr-settings-ia-root .vr-ia-plugin-card-header{padding:12px 0}
.vr-settings-ia-root .vr-ia-plugin-card-body{margin:0;border-top:0}
.vr-settings-ia-root .vr-ia-plugin-card-name{font-size:15px}
.vr-ia-mode-option{border-color:transparent;background:var(--dsw-alias-bg-module-platform);padding:14px 12px}
.vr-ia-mode-option.vr-ia-mode-selected{border-color:var(--vr-ux-accent);background:color-mix(in srgb,var(--vr-ux-accent) 9%,transparent);box-shadow:none}
.vr-ia-mode-option .vr-ia-mode-copy strong{font-size:15px}
.vr-ia-model-summary{padding:11px 12px;border:0;background:var(--dsw-alias-bg-module-platform)}
.vr-ia-model-summary .vr-btn{border:0;padding:6px 9px}
.vr-ia-add-model>summary{border:0;background:var(--dsw-alias-bg-module-platform);text-align:left;color:var(--dsw-alias-label-primary)}
.vr-ia-egress-flow{display:flex;flex-direction:column;gap:7px;padding:10px 12px;margin:12px 0;border-radius:10px;background:var(--dsw-alias-bg-module-platform)}
.vr-ia-flow-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:12px;font-weight:600}
.vr-ia-flow-node{display:flex;align-items:center;gap:6px}
.vr-ia-flow-node::before{content:"";display:block;width:17px;height:17px;background:currentColor;mask:var(--vr-flow-icon) center/contain no-repeat}
.vr-ia-flow-image{--vr-flow-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7'%3E%3Crect x='3' y='3' width='18' height='18' rx='3'/%3E%3Cpath d='m3 17 6-6 4 4 3-3 5 5'/%3E%3Ccircle cx='15.5' cy='8' r='1.5'/%3E%3C/svg%3E")}
.vr-ia-flow-cloud{--vr-flow-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7'%3E%3Cpath d='M7 18h11a4 4 0 0 0 0-8 6 6 0 0 0-11-1 4.5 4.5 0 0 0 0 9Z'/%3E%3C/svg%3E")}
.vr-ia-flow-local{--vr-flow-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.7'%3E%3Crect x='3' y='4' width='18' height='13' rx='2'/%3E%3Cpath d='M8 21h8m-4-4v4'/%3E%3C/svg%3E")}
.vr-ia-flow-arrow{color:var(--dsw-alias-label-tertiary)}
.vr-ia-egress-flow p{margin:0!important}
.vr-ia-flow-details>summary{font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.vr-ia-flow-details[open]>p{margin-top:8px!important}

/* Maintainer home hierarchy: a single model list with source icons, not stacked panels. */
.vr-settings-ia-root .vr-ia-page-head{align-items:center;margin:0 0 14px}
.vr-settings-ia-root .vr-ia-page-head .vr-hint{margin:3px 0 0}
.vr-settings-ia-root .vr-ia-guide-button{min-height:28px;padding:4px 8px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px}
.vr-settings-ia-root .vr-ia-plugin-card+.vr-ia-plugin-card{padding-top:5px;margin-top:8px}
.vr-settings-ia-root .vr-ia-plugin-card-header{padding:9px 0}
.vr-settings-ia-root .vr-ia-subcard{padding:4px 0}
.vr-settings-ia-root .vr-ia-mode-option{padding:12px;min-height:70px}
.vr-settings-ia-root [data-vr-model-status]{margin:0 0 4px}
.vr-settings-ia-root [data-vr-model-status] strong{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.vr-settings-ia-root [data-vr-home-routing]{align-items:center;padding:8px 0 12px}
.vr-settings-ia-root [data-vr-home-routing] .vr-hint{margin:2px 0 0}
.vr-settings-ia-root [data-vr-home-model-list]{border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:0 12px}
.vr-settings-ia-root [data-vr-home-model-list] .vr-ia-model-summary{display:flex;align-items:center;gap:10px;margin:0;padding:12px 0;border:0;border-radius:0;background:transparent;min-width:0}
.vr-settings-ia-root [data-vr-home-model-list] .vr-ia-model-summary+.vr-ia-model-summary{border-top:1px solid var(--dsw-alias-border-l2)}
.vr-settings-ia-root [data-vr-model-source]::before{content:"";display:block;flex:0 0 30px;height:30px;border-radius:8px;background:var(--dsw-alias-label-secondary);mask:var(--vr-source-icon) center/22px 22px no-repeat}
.vr-settings-ia-root [data-vr-model-source="dsh"]{--vr-source-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.6' stroke-linejoin='round'%3E%3Cpath d='m12 3 9 5-9 5-9-5 9-5Zm9 5v8l-9 5-9-5V8m9 5v8'/%3E%3C/svg%3E")}
.vr-settings-ia-root [data-vr-model-source="local"]{--vr-source-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.6' stroke-linecap='round'%3E%3Crect x='3' y='4' width='18' height='13' rx='2'/%3E%3Cpath d='M8 21h8m-4-4v4'/%3E%3C/svg%3E")}
.vr-settings-ia-root [data-vr-model-source="free"]{--vr-source-icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.6' stroke-linejoin='round'%3E%3Cpath d='M7 18h11a4 4 0 0 0 0-8 6 6 0 0 0-11-1 4.5 4.5 0 0 0 0 9Z'/%3E%3C/svg%3E")}
.vr-settings-ia-root [data-vr-home-model-list] .vr-ia-model-summary .vr-ia-grow{flex:1 1 100px}
.vr-settings-ia-root .vr-ia-add-model{margin:0;border-top:1px solid var(--dsw-alias-border-l2)}
.vr-settings-ia-root .vr-ia-add-model>summary{padding:11px 0;background:transparent;font-size:13px;border-radius:0;color:var(--dsw-alias-brand-primary)}
.vr-settings-ia-root .vr-ia-add-model>summary:focus-visible{outline:2px solid var(--vr-ux-accent);outline-offset:2px}
.vr-settings-ia-root .vr-ia-egress-flow[data-vr-egress-notice]{border:0;border-radius:0;background:transparent;padding:10px 0 2px;margin:8px 0 0}
.vr-settings-ia-root .vr-ia-flow-row{font-size:12px}
.vr-settings-ia-root .vr-ia-flow-details>summary,.vr-settings-ia-root .vr-ia-privacy>summary{font-size:12px}
@media(max-width:480px){.vr-settings-ia-root [data-vr-home-model-list]{padding:0 8px}.vr-settings-ia-root [data-vr-model-source]::before{flex-basis:22px}.vr-settings-ia-root .vr-ia-page-head{align-items:flex-start}}


/* Approved mockup: aligned model/source/capability/action columns; responsive stacking. */
.vr-settings-ia-root .vr-ia-section-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;position:relative}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-plugin-card-header{flex:1;min-width:0}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-add-model{flex:none;position:relative;border:0;margin:0}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-add-model>summary{background:var(--dsw-alias-brand-primary);color:var(--vr-solid-panel);border-radius:8px;padding:7px 12px;font-weight:600}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-add-model>.vr-ia-actions{position:absolute;right:0;top:calc(100% + 6px);z-index:12;min-width:220px;display:grid;gap:4px;margin:0;padding:8px;border:1px solid var(--vr-solid-line);border-radius:10px;background:var(--vr-solid-panel);color:var(--vr-solid-text);box-shadow:0 8px 24px #0004}
.vr-settings-ia-root [data-vr-model-table]{padding:0;overflow:visible;--vr-table-columns:minmax(0,1.4fr) minmax(0,1fr) minmax(0,1.05fr) minmax(54px,auto) minmax(46px,auto)}
.vr-settings-ia-root .vr-ia-table-head,.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary{display:grid;grid-template-columns:var(--vr-table-columns);gap:8px;align-items:center;padding:10px 12px}
.vr-settings-ia-root .vr-ia-table-head{background:var(--dsw-alias-bg-module-platform);border-radius:11px 11px 0 0;border-bottom:1px solid var(--dsw-alias-border-l2);font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary)}
.vr-settings-ia-root .vr-ia-table-head span:last-child{grid-column:4/6}
.vr-settings-ia-root [data-vr-model-source]::before{display:none}
.vr-settings-ia-root [data-vr-model-source]>.vr-ia-grow{grid-column:1;grid-row:1;display:flex;align-items:center;gap:8px}
.vr-settings-ia-root [data-vr-model-source]>.vr-ia-grow::before{content:"";flex:0 0 20px;height:20px;background:var(--dsw-alias-label-secondary);mask:var(--vr-source-icon) center/19px 19px no-repeat}
.vr-settings-ia-root .vr-ia-model-origin{grid-column:2;grid-row:1;font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;min-width:0}
.vr-settings-ia-root .vr-ia-capability-placeholder,.vr-settings-ia-root .vr-ia-free-status{grid-column:3;grid-row:1;font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.vr-settings-ia-root .vr-ia-model-test{grid-column:4;grid-row:1}
.vr-settings-ia-root .vr-ia-model-edit{grid-column:5;grid-row:1}
.vr-settings-ia-root .vr-ia-free-actions{grid-column:4/6;grid-row:1;display:flex;gap:5px;align-items:center;justify-content:flex-end}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-control]{display:contents!important}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-status]{grid-column:3;grid-row:1;overflow-wrap:anywhere}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary]{grid-column:4;grid-row:1;min-width:0;white-space:normal;padding:4px 7px!important}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-progress]{grid-column:1/-1;grid-row:2}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary:has([data-vr-capability-control]) .vr-ia-capability-placeholder{display:none}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary>.vr-btn{border:1px solid var(--dsw-alias-border-l2);padding:4px 8px;min-height:28px}
.vr-settings-ia-root .vr-ia-privacy{margin-top:16px;padding:14px 0 0;border-top:1px solid var(--dsw-alias-border-l2)}
.vr-settings-ia-root .vr-ia-privacy-heading{font-size:15px;margin:0 0 8px;font-weight:600}
.vr-settings-ia-root .vr-ia-privacy-grid{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:16px;align-items:start}
.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-egress-flow{margin:0;padding:0}
.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-toggle-row{padding:0 0 0 14px;border-left:1px solid var(--dsw-alias-border-l2);align-items:flex-start}
@container dvr-settings (max-width:540px){.vr-settings-ia-root [data-vr-model-table]{--vr-table-columns:minmax(0,1.2fr) minmax(0,1fr) 72px 48px}.vr-settings-ia-root .vr-ia-table-head{display:none}.vr-settings-ia-root [data-vr-model-source]>.vr-ia-grow{grid-column:1/3}.vr-settings-ia-root .vr-ia-model-origin{grid-column:1;grid-row:2}.vr-settings-ia-root .vr-ia-capability-placeholder,.vr-settings-ia-root .vr-ia-free-status,.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-status]{grid-column:2/5;grid-row:2}.vr-settings-ia-root .vr-ia-model-edit{grid-column:4}.vr-settings-ia-root .vr-ia-model-test,.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary]{grid-column:3}.vr-settings-ia-root .vr-ia-free-actions{grid-column:3/5}.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-progress]{grid-row:3}.vr-settings-ia-root .vr-ia-privacy-grid{grid-template-columns:1fr;gap:10px}.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-toggle-row{border-left:0;padding:4px 0}}


/* Final approved home details. Container width matters inside the Host settings dialog. */
.vr-settings-ia-root{container-type:inline-size;container-name:dvr-settings}
.vr-settings-ia-root .vr-ia-page-title{display:flex;align-items:center;gap:9px;font-size:22px;line-height:1.25}
.vr-settings-ia-root .vr-ia-page-title>.vr-ia-section-icon{width:25px;height:25px}
.vr-settings-ia-root .vr-ia-section-icon{flex:none;color:var(--dsw-alias-label-primary)}
.vr-settings-ia-root .vr-ia-guide-button{border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:6px 10px}
.vr-settings-ia-root [data-vr-settings-card="local"],.vr-settings-ia-root [data-vr-settings-card="advanced"],.vr-settings-ia-root [data-vr-settings-card="diagnostics"]{margin-top:0;padding-top:0}
.vr-settings-ia-root [data-vr-settings-card="local"]{margin-top:9px}
.vr-settings-ia-root [data-vr-settings-card="local"] .vr-ia-plugin-card-header,.vr-settings-ia-root [data-vr-settings-card="advanced"] .vr-ia-plugin-card-header,.vr-settings-ia-root [data-vr-settings-card="diagnostics"] .vr-ia-plugin-card-header{min-height:40px;padding:10px 1px}
.vr-settings-ia-root .vr-ia-flow-node{padding:6px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-module-platform)}
.vr-settings-ia-root .vr-ia-table-head,.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary{grid-template-columns:var(--vr-table-columns)}
.vr-settings-ia-root [data-vr-model-table]{--vr-table-columns:minmax(0,1.65fr) minmax(0,1fr) minmax(0,1fr) 76px 52px}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary>.vr-btn{justify-self:stretch}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary]{justify-self:stretch}
@container dvr-settings (max-width:540px){.vr-settings-ia-root [data-vr-model-table]{--vr-table-columns:minmax(0,1.2fr) minmax(0,1fr) 72px 48px}.vr-settings-ia-root .vr-ia-mode-options{gap:6px}.vr-settings-ia-root .vr-ia-mode-option{padding:9px 7px}}
@container dvr-settings (max-width:370px){.vr-settings-ia-root .vr-ia-mode-options{grid-template-columns:1fr}.vr-settings-ia-root .vr-ia-page-title{font-size:18px}.vr-settings-ia-root .vr-ia-page-title>.vr-ia-section-icon{width:20px;height:20px}}


/* Actual macOS review at 8b57d6e: the Host brand token is white in dark mode,
   and verbose capability status inflated a single row. Keep the approved blue
   control accent and compact row while retaining full status in the tooltip. */
.vr-settings-ia-root{--vr-action-blue:#2d65bf}
body[data-ds-dark-theme] .vr-settings-ia-root{--vr-action-blue:#386dcc}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-add-model>summary{background:var(--vr-action-blue);color:#fff}
.vr-settings-ia-root input[role="switch"]:checked{background:var(--vr-action-blue);border-color:var(--vr-action-blue)}
.vr-settings-ia-root input[role="switch"]:checked:before{background:#fff}
.vr-settings-ia-root .vr-ia-mode-option input{accent-color:var(--vr-action-blue)}
.vr-settings-ia-root [data-vr-model-status]:empty{display:none}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-status]{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.4}
.vr-settings-ia-root [data-vr-settings-card="strategy"] [data-vr-strategy-expert]:not([open]){padding:0;margin:0;border:0}
.vr-settings-ia-root [data-vr-settings-card="strategy"] [data-vr-strategy-expert]:not([open])>summary{min-height:0;padding:8px 0}
.vr-settings-ia-root [data-vr-settings-card="strategy"] .vr-ia-plugin-card-body{padding-bottom:0}

@media (max-width:560px){.vr-ia-mode-options{grid-template-columns:1fr}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps{gap:4px;padding:10px}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div{font-size:11px}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(2),.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(6),.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:last-child{font-size:0}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(4){padding:4px}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(3):before{display:none}.vr-onboarding-dialog{padding:16px!important}.vr-onboarding-dialog[data-vr-onboarding-page="3"] .vr-onboarding-steps{grid-template-columns:1fr}}
@media (max-width:760px){.vr-ia-page-head{align-items:stretch;flex-direction:column}.vr-ia-guide-button{align-self:flex-start}.vr-ia-subgrid{grid-template-columns:1fr}.vr-ia-card-footer{align-items:flex-start;flex-direction:column}.vr-ia-save-actions{width:100%;justify-content:flex-end}}

/* DVR settings visual contract: see docs/architecture/dvr-settings-design.md.
   Productive UI: native text roles, 4px spatial rhythm, deliberate group gaps.
   One final home layout block owns density instead of incremental overrides. */
.vr-settings-ia-root{
  --vr-type-title:18px;--vr-line-title:28px;
  --vr-type-section:14px;--vr-line-section:22px;
  --vr-type-body:14px;--vr-line-body:22px;
  --vr-type-caption:12px;--vr-line-caption:18px;
  --vr-space-1:4px;--vr-space-2:8px;--vr-space-3:12px;--vr-space-4:16px;--vr-space-section:24px;
  --vr-disclosure-hover:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);--vr-disclosure-active:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent);
  --vr-weight-heading:600;--vr-weight-body:400;
  --vr-action-height:28px;
}
.vr-settings-ia-root .vr-ia-page-head{flex-direction:row;align-items:center;gap:var(--vr-space-3);margin:0 0 var(--vr-space-4)}
.vr-settings-ia-root .vr-ia-page-title{margin:0;font-size:var(--vr-type-title);line-height:var(--vr-line-title);font-weight:500;gap:var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-page-title>.vr-ia-section-icon{width:18px;height:18px}
.vr-settings-ia-root .vr-ia-guide-button{box-sizing:border-box;height:var(--vr-action-height);min-height:var(--vr-action-height);padding:0 var(--vr-space-2);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);border-radius:var(--dsw-radius-sm,6px)}
.vr-settings-ia-root .vr-ia-card-list{gap:0;padding:0;margin:0}
.vr-settings-ia-root .vr-ia-plugin-card+.vr-ia-plugin-card{margin-top:var(--vr-space-section);padding-top:0;border-top:0}
.vr-settings-ia-root .vr-ia-plugin-card-header{min-height:24px;padding:0;gap:var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-plugin-card-name,.vr-settings-ia-root .vr-ia-privacy-heading{font-size:var(--vr-type-section);line-height:var(--vr-line-section);font-weight:var(--vr-weight-heading)}
.vr-settings-ia-root .vr-ia-plugin-card-body{padding:0;margin:0}
.vr-settings-ia-root [data-vr-settings-card="strategy"] .vr-ia-subcard,.vr-settings-ia-root [data-vr-settings-card="general"] .vr-ia-subcard{margin:0;padding:0}
.vr-settings-ia-root .vr-ia-mode-options{gap:var(--vr-space-3);margin-top:var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-mode-option{min-height:64px;padding:var(--vr-space-3);gap:var(--vr-space-1);border-radius:var(--dsw-radius-md,8px);border-color:var(--dsw-alias-border-l2);background:transparent}
.vr-settings-ia-root .vr-ia-mode-option.vr-ia-mode-selected{border-color:var(--vr-ux-accent);background:color-mix(in srgb,var(--vr-ux-accent) 9%,transparent)}
.vr-settings-ia-root .vr-ia-mode-select{gap:var(--vr-space-2);align-items:flex-start}
.vr-settings-ia-root .vr-ia-mode-option input{margin:var(--vr-space-1) 0 0}
.vr-settings-ia-root .vr-ia-mode-copy{gap:0}
.vr-settings-ia-root .vr-ia-mode-option .vr-ia-mode-copy strong{font-size:var(--vr-type-body);line-height:var(--vr-line-body);font-weight:500}
.vr-settings-ia-root .vr-ia-mode-copy .vr-hint{font-size:var(--vr-type-caption);line-height:var(--vr-line-caption)}
.vr-settings-ia-root [data-vr-settings-card="strategy"] [data-vr-strategy-expert]:not([open])>summary{padding:var(--vr-space-1) 0;font-size:var(--vr-type-caption);line-height:var(--vr-line-caption)}
.vr-settings-ia-root [data-vr-settings-card="strategy"] [data-vr-strategy-expert][open]{padding:var(--vr-space-1) 0 var(--vr-space-2)}
.vr-settings-ia-root [data-vr-settings-card="strategy"] [data-vr-strategy-expert][open] .vr-ia-subcard{padding:var(--vr-space-1) 0}
.vr-settings-ia-root [data-vr-settings-card="strategy"] .vr-ia-mode-header{justify-content:flex-end;min-height:0;margin:0 0 var(--vr-space-1)}
.vr-settings-ia-root [data-vr-home-routing]{padding:var(--vr-space-1) 0 var(--vr-space-2);gap:var(--vr-space-2)}
.vr-settings-ia-root [data-vr-home-routing] .vr-ia-field-head{margin:0}
.vr-settings-ia-root [data-vr-home-routing] .vr-label,.vr-settings-ia-root .vr-ia-privacy-grid .vr-label{font-size:var(--vr-type-body);line-height:var(--vr-line-body);font-weight:500}
.vr-settings-ia-root [data-vr-home-routing] .vr-hint{margin:0;font-size:var(--vr-type-caption);line-height:var(--vr-line-caption)}
.vr-settings-ia-root .vr-ia-section-toolbar{gap:var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-add-model>summary{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:var(--vr-action-height);min-height:var(--vr-action-height);padding:0 var(--vr-space-2);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);font-weight:500;white-space:nowrap;text-align:center}
.vr-settings-ia-root .vr-ia-table-head{padding:var(--vr-space-1) var(--vr-space-2);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);font-weight:500;gap:var(--vr-space-2)}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary{padding:var(--vr-space-2) var(--vr-space-3);gap:var(--vr-space-2);min-height:44px;box-sizing:border-box}
.vr-settings-ia-root [data-vr-model-source]>.vr-ia-grow{gap:var(--vr-space-2);min-width:0}
.vr-settings-ia-root [data-vr-model-source]>.vr-ia-grow::before{flex-basis:16px;height:16px;mask-size:16px 16px}
.vr-settings-ia-root .vr-ia-model-summary strong{font-size:var(--vr-type-body);line-height:var(--vr-line-body);font-weight:500;min-width:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.vr-settings-ia-root .vr-ia-model-origin,.vr-settings-ia-root .vr-ia-free-status,.vr-settings-ia-root .vr-ia-capability-placeholder,.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-status]{font-size:var(--vr-type-caption);line-height:var(--vr-line-caption)}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary>.vr-btn,.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary]{box-sizing:border-box;min-height:var(--vr-action-height);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);padding:var(--vr-space-1) var(--vr-space-1)!important;font-weight:400}
.vr-settings-ia-root .vr-ia-privacy{margin-top:var(--vr-space-4);padding:var(--vr-space-3) 0 0}
.vr-settings-ia-root .vr-ia-privacy-heading{margin:0 0 var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-privacy-grid{grid-template-columns:minmax(0,1.8fr) minmax(0,1fr);gap:var(--vr-space-4);align-items:start}
.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-egress-flow{gap:var(--vr-space-1)}
.vr-settings-ia-root .vr-ia-flow-row{gap:var(--vr-space-1);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);font-weight:500}
.vr-settings-ia-root .vr-ia-flow-node{padding:2px var(--vr-space-1);gap:var(--vr-space-1)}
.vr-settings-ia-root .vr-ia-flow-node::before{width:14px;height:14px}
.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-toggle-row{gap:var(--vr-space-2);padding:0 0 0 var(--vr-space-4);border-left:0}
.vr-settings-ia-root .vr-ia-privacy-grid .vr-ia-field-head{margin:0}
.vr-settings-ia-root .vr-ia-privacy-grid .vr-hint{font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);margin:0}
.vr-settings-ia-root .vr-ia-flow-details>summary{line-height:var(--vr-line-caption)}
.vr-settings-ia-root .vr-ia-model-origin{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary]{max-width:100%;overflow-wrap:anywhere}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-free-actions{justify-content:flex-start;flex-wrap:wrap;min-width:0;gap:var(--vr-space-1)}
.vr-settings-ia-root [data-vr-model-table] .vr-ia-free-actions .vr-ia-badges{flex-basis:100%;order:1;gap:var(--vr-space-1);font-size:11px}
.vr-settings-ia-root .vr-ia-mode-help>button{width:24px;height:24px}
@container dvr-settings (max-width:340px){.vr-settings-ia-root [data-vr-model-table]{--vr-table-columns:minmax(0,1.2fr) minmax(0,1fr) 60px 42px}}
.vr-settings-ia-root .vr-ia-plugin-card+.vr-ia-plugin-card:is([data-vr-settings-card="local"],[data-vr-settings-card="advanced"],[data-vr-settings-card="diagnostics"]){margin:0;padding:0;border-top:1px solid var(--dsw-alias-border-l2)}
.vr-settings-ia-root .vr-ia-plugin-card+.vr-ia-plugin-card[data-vr-settings-card="local"]{margin-top:var(--vr-space-section)}
.vr-settings-ia-root [data-vr-settings-card="local"] .vr-ia-plugin-card-header,.vr-settings-ia-root [data-vr-settings-card="advanced"] .vr-ia-plugin-card-header,.vr-settings-ia-root [data-vr-settings-card="diagnostics"] .vr-ia-plugin-card-header{min-height:44px;padding:var(--vr-space-2) var(--vr-space-1);gap:var(--vr-space-2);border-radius:6px}
.vr-settings-ia-root .vr-ia-section-icon{width:16px;height:16px}
@container dvr-settings (max-width:540px){.vr-settings-ia-root .vr-ia-privacy-grid{grid-template-columns:1fr;gap:var(--vr-space-2)}.vr-settings-ia-root .vr-ia-privacy-grid>.vr-ia-toggle-row{border-left:0;padding:0}}
@container dvr-settings (max-width:340px){.vr-settings-ia-root .vr-ia-page-head{flex-wrap:wrap}}


/* Shared presentation finish: guide, chooser, editors and disclosure stack.
   Keep native typography and the same 4/8/12/16 rhythm without host zoom. */
.vr-settings-ia-root .vr-ia-card-footer{padding:8px 0 0;gap:8px}
.vr-settings-ia-root .vr-ia-card-footer .vr-btn{box-sizing:border-box;min-height:28px;padding:4px 10px;font-size:12px;line-height:18px}
.vr-settings-ia-root .vr-ia-plugin-card[data-vr-settings-card="general"] .vr-ia-section-toolbar>.vr-ia-plugin-card-header .vr-ia-chevron{margin-right:4px}
.vr-settings-ia-root .vr-ia-plugin-card:is([data-vr-settings-card="local"],[data-vr-settings-card="advanced"],[data-vr-settings-card="diagnostics"]) .vr-ia-plugin-card-header[aria-expanded="false"] .vr-ia-chevron{transform:rotate(-90deg)}
.vr-settings-ia-root .vr-ia-plugin-card:is([data-vr-settings-card="local"],[data-vr-settings-card="advanced"],[data-vr-settings-card="diagnostics"]) .vr-ia-plugin-card-header[aria-expanded="true"] .vr-ia-chevron{transform:none}
.vr-settings-ia-root button.vr-ia-plugin-card-header,.vr-settings-ia-root button.vr-ia-plugin-card-header[aria-expanded="true"]{background:transparent;border-radius:6px}
.vr-settings-ia-root button.vr-ia-plugin-card-header:hover{background:var(--vr-disclosure-hover)}
.vr-settings-ia-root button.vr-ia-plugin-card-header:active{background:var(--vr-disclosure-active)}
.vr-settings-ia-root button.vr-ia-plugin-card-header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.vr-settings-ia-root .vr-ia-plugin-card:is([data-vr-settings-card="local"],[data-vr-settings-card="advanced"],[data-vr-settings-card="diagnostics"]).vr-ia-plugin-card-open .vr-ia-plugin-card-body{padding:var(--vr-space-3) 4px var(--vr-space-4)}
.vr-settings-ia-root .vr-ia-subcard .vr-field{gap:4px;padding:12px 0}
.vr-settings-ia-root .vr-ia-subcard .vr-field .vr-label{font-size:13px;line-height:20px;font-weight:500}
.vr-settings-ia-root .vr-ia-subcard .vr-field .vr-hint{font-size:12px;line-height:18px}
.vr-settings-ia-root .vr-ia-subcard .vr-input{box-sizing:border-box;min-height:32px;font-size:14px;line-height:22px}
.vr-settings-ia-root [data-vr-local-model-editor]{margin-top:12px;padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px}
.vr-settings-ia-root [data-vr-local-model-editor]>.vr-ia-subcard{padding:8px 0}
.vr-settings-ia-root [data-vr-local-model-editor] .vr-ia-backend-head{padding:8px 0 4px;gap:8px}
.vr-settings-ia-root [data-vr-local-model-editor] .vr-ia-backend-head strong{font-size:14px;line-height:22px;font-weight:500}
.vr-settings-ia-root #vr-vision-backend-chain{margin-top:8px;padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px}
.vr-settings-ia-root #vr-vision-backend-chain .vr-ia-field-head{gap:8px}
.vr-settings-ia-root #vr-vision-backend-chain .vr-chain-row{gap:8px}
.vr-settings-ia-root .vr-ia-model-picker{padding:20px;border-radius:12px}
.vr-settings-ia-root .vr-ia-picker-head{margin-bottom:12px;gap:12px;align-items:flex-start}
.vr-settings-ia-root .vr-ia-picker-head h3{font-size:18px;line-height:28px;font-weight:500;margin:0 0 4px}
.vr-settings-ia-root .vr-ia-picker-head .vr-hint,.vr-settings-ia-root .vr-ia-model-picker .vr-hint{font-size:12px;line-height:18px}
.vr-settings-ia-root .vr-ia-picker-head>button{min-width:28px;height:28px;padding:0;font-size:18px;line-height:24px}
.vr-settings-ia-root .vr-ia-model-picker>input{min-height:36px;margin:4px 0 8px;font-size:14px;line-height:22px}
.vr-settings-ia-root .vr-ia-model-search-results{gap:2px}
.vr-settings-ia-root .vr-ia-model-search-results>.vr-btn{min-height:40px;padding:8px;border-radius:6px;font-size:14px;line-height:22px}
.vr-settings-ia-root .vr-ia-model-search-results>.vr-btn .vr-ia-grow{gap:0}
.vr-settings-ia-root .vr-ia-picker-footer{margin-top:12px}
.vr-onboarding-dialog{box-sizing:border-box;gap:12px!important;padding:20px!important}
.vr-onboarding-dialog .vr-onboarding-title{font-size:18px;line-height:28px;font-weight:500}
.vr-onboarding-dialog .vr-onboarding-text{font-size:13px;line-height:20px}
.vr-onboarding-dialog>.vr-onboarding-text:first-child{font-size:12px;line-height:18px;font-weight:500;letter-spacing:0;padding-bottom:8px}
.vr-onboarding-dialog .vr-onboarding-steps{gap:8px}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button{box-sizing:border-box;min-height:88px;height:100%;gap:8px;padding:12px 8px;font-size:14px;line-height:22px;font-weight:500;border-radius:8px}
.vr-onboarding-dialog:not([data-vr-onboarding-page="4"]) .vr-onboarding-steps button:before{width:24px;height:24px;mask-size:20px 20px}
.vr-onboarding-dialog .vr-onboarding-actions{gap:8px;padding-top:4px}
.vr-onboarding-dialog .vr-onboarding-actions button{box-sizing:border-box;min-height:32px;padding:4px 12px;font-size:13px;line-height:20px;font-weight:500}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps{padding:12px;border-radius:12px}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:first-child{min-height:48px;font-size:13px;line-height:20px}
.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps>div:nth-child(4){padding:4px 6px}
@media(max-width:560px){.vr-onboarding-dialog{padding:16px!important}.vr-onboarding-dialog[data-vr-onboarding-page="4"] .vr-onboarding-steps{padding:8px;gap:4px}}


/* Optical alignment: use actual centered content boxes, not a text plus glyph
   or fixed-height boxes with asymmetric padding. */
.vr-settings-ia-root .vr-ia-add-icon,.vr-settings-ia-root .vr-ia-section-icon,.vr-settings-ia-root .vr-ia-chevron{display:block;flex:none;align-self:center}
.vr-settings-ia-root .vr-ia-add-label{display:block;line-height:18px}
.vr-settings-ia-root .vr-ia-add-model>summary::marker{content:""}
.vr-settings-ia-root .vr-ia-section-toolbar>.vr-ia-plugin-card-header{align-items:center}
.vr-settings-ia-root .vr-ia-guide-button,.vr-settings-ia-root [data-vr-model-table] .vr-ia-model-summary>.vr-btn,.vr-settings-ia-root [data-vr-model-table] [data-vr-capability-primary],.vr-settings-ia-root .vr-ia-card-footer .vr-btn,.vr-settings-ia-root .vr-ia-picker-head>button{display:inline-flex;justify-content:center;align-items:center;text-align:center}
.vr-settings-ia-root .vr-ia-mode-help>button{box-sizing:border-box;padding:0;align-items:center;justify-items:center}
.vr-settings-ia-root .vr-ia-flow-arrow{display:inline-flex;align-items:center;justify-content:center;min-width:14px;height:18px;line-height:18px}
.vr-settings-ia-root [data-vr-strategy-expert]>summary,.vr-settings-ia-root .vr-ia-flow-details>summary{display:flex;align-items:center;gap:5px;list-style:none}
.vr-settings-ia-root [data-vr-strategy-expert]>summary::-webkit-details-marker,.vr-settings-ia-root .vr-ia-flow-details>summary::-webkit-details-marker{display:none}
.vr-settings-ia-root [data-vr-strategy-expert]>summary::before,.vr-settings-ia-root .vr-ia-flow-details>summary::before{content:"";box-sizing:border-box;width:7px;height:7px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);flex:none}
.vr-settings-ia-root [data-vr-strategy-expert][open]>summary::before,.vr-settings-ia-root .vr-ia-flow-details[open]>summary::before{transform:rotate(45deg)}
.vr-onboarding-dialog .vr-onboarding-actions button{display:inline-flex;align-items:center;justify-content:center;text-align:center}

/* OCR follows the same flat settings-row rhythm. Only actionable operations
   compete for space; offline import remains accessible in a native disclosure. */
.vr-settings-ia-root .vr-ia-ocr-panel{display:flex;flex-direction:column;gap:var(--vr-space-3);padding:0 0 var(--vr-space-3)}
.vr-settings-ia-root .vr-ia-ocr-heading{display:flex;align-items:center;justify-content:space-between;gap:var(--vr-space-2)}
.vr-settings-ia-root .vr-ia-ocr-heading .vr-ia-subtitle{margin:0;font-size:var(--vr-type-section);line-height:var(--vr-line-section)}
.vr-settings-ia-root .vr-ia-ocr-refresh{display:inline-flex;align-items:center;justify-content:center;min-width:32px;min-height:32px;padding:0;background:transparent;color:var(--dsw-alias-label-secondary);border:0;border-radius:6px}
.vr-settings-ia-root .vr-ia-ocr-refresh:hover:not(:disabled),.vr-settings-ia-root .vr-ia-ocr-more>summary:hover{background:var(--vr-disclosure-hover)}
.vr-settings-ia-root .vr-ia-ocr-engine+.vr-ia-ocr-engine{border-top:1px solid var(--dsw-alias-border-l2);padding-top:var(--vr-space-3)}
.vr-settings-ia-root .vr-ia-ocr-engine-row{display:flex;align-items:center;justify-content:space-between;gap:var(--vr-space-3);min-height:44px;min-width:0}
.vr-settings-ia-root .vr-ia-ocr-copy{flex:1;min-width:0;display:flex;flex-direction:column;gap:var(--vr-space-1)}
.vr-settings-ia-root .vr-ia-ocr-copy>strong{font-size:var(--vr-type-body);line-height:var(--vr-line-body);font-weight:500}
.vr-settings-ia-root .vr-ia-ocr-copy>.vr-hint,.vr-settings-ia-root .vr-ia-ocr-fallback{margin:0;font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);color:var(--dsw-alias-label-secondary)}
.vr-settings-ia-root .vr-ia-ocr-status{display:flex;align-items:baseline;gap:6px;margin:0;font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.vr-settings-ia-root .vr-ia-ocr-dot{flex:none;align-self:center;width:7px;height:7px;border-radius:50%;background:currentColor}
.vr-settings-ia-root [data-vr-ocr-status="ready"] .vr-ia-ocr-dot{color:var(--dsw-alias-semantic-success,#269b67)}
.vr-settings-ia-root [data-vr-ocr-status="warning"]{color:var(--dsw-alias-semantic-warning,#bb8439)}
.vr-settings-ia-root .vr-ia-ocr-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:var(--vr-space-2);min-width:0;max-width:100%}
.vr-settings-ia-root .vr-ia-ocr-actions .vr-btn{min-height:32px;max-width:100%;padding:5px 10px;white-space:normal;font-size:var(--vr-type-caption);line-height:var(--vr-line-caption)}
.vr-settings-ia-root .vr-ia-ocr-meta{font-size:var(--vr-type-caption);color:var(--dsw-alias-label-secondary)}
.vr-settings-ia-root .vr-ia-ocr-more{margin-top:var(--vr-space-2);min-width:0}
.vr-settings-ia-root .vr-ia-ocr-more>summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:var(--vr-type-caption);line-height:var(--vr-line-caption);padding:6px 0;border-radius:6px}
.vr-settings-ia-root .vr-ia-ocr-offline-body{display:flex;flex-direction:column;gap:var(--vr-space-2);padding:var(--vr-space-2) 0 0;min-width:0}
.vr-settings-ia-root .vr-ia-ocr-offline-body .vr-hint{margin:0}
.vr-settings-ia-root .vr-ia-ocr-offline-body input[type="file"]{max-width:100%;width:100%;min-width:0}
.vr-settings-ia-root .vr-ia-ocr-offline-body .vr-ia-ocr-actions{justify-content:flex-start}
.vr-settings-ia-root .vr-ia-subcard .vr-ia-ocr-default{display:grid;grid-template-columns:minmax(0,1fr) minmax(112px,auto);align-items:center;gap:var(--vr-space-1) var(--vr-space-3)}
.vr-settings-ia-root .vr-ia-ocr-default>.vr-ia-field-head{margin:0}
.vr-settings-ia-root .vr-ia-ocr-default>.vr-hint{grid-column:1/-1;margin:0}
@container dvr-settings (max-width:400px){.vr-settings-ia-root .vr-ia-ocr-engine-row{flex-wrap:wrap;align-items:flex-start}.vr-settings-ia-root .vr-ia-ocr-copy{flex-basis:100%}.vr-settings-ia-root .vr-ia-ocr-actions{justify-content:flex-start}.vr-settings-ia-root .vr-ia-subcard .vr-ia-ocr-default{grid-template-columns:1fr}}

`

export function injectSettingsNativeCardStyle(html) {
  if (typeof html !== 'string' || html.includes(CARD_MARK)) return html
  const style = `<style ${CARD_MARK}>${SETTINGS_NATIVE_CARD_STYLE}</style>`
  const closeHead = html.indexOf('</head>')
  return closeHead === -1
    ? `${html}${style}`
    : `${html.slice(0, closeHead)}${style}${html.slice(closeHead)}`
}