// Test-only hook/DOM adapter. The actual Settings component owns every
// callback, projection and polling effect. This is not a full React renderer;
// the exact real-Host gates still cover React reconciliation and focus.
export async function prepareNativeBenchmarkBrowser(page, settingsSource) {
  await page.evaluate(() => {
    window.__ModuleLoader__ = { load(spec) { window.__nativeBenchmarkSpec = spec } }
    window.mountBenchmarkFixture = () => {
      const selection={provider:'demo',model:'vision'}
      const states=[{general:true},{},undefined,undefined,undefined,{status:'idle'},
        {status:'ready',groups:[],failures:[]},{ollama:false,lmstudio:false,developer:false},
        {status:'ready',capabilities:{},builtinFallback:[],anonymousRpmPerModel:2}]
      states[18]={selection};states[19]={}
      const effects=[]
      let cursor=0,renderQueued=false,disposed=false,ready=false
      const schedule=()=>{
        if(!ready||renderQueued||disposed)return
        renderQueued=true
        queueMicrotask(()=>{renderQueued=false;if(!disposed)render()})
      }
      const React={
        Fragment:Symbol('Fragment'),
        createElement(type,props,...children){return {type,props:props||{},children}},
        useMemo(fn){return fn()},
        useSyncExternalStore(_subscribe,get){return get()},
        useState(initial){const slot=cursor++;if(!(slot in states))states[slot]=initial;return [states[slot],next=>{states[slot]=typeof next==='function'?next(states[slot]):next;schedule()}]},
        useEffect(fn){effects.push(fn)},useRef(current){return {current}}
      }
      const scope={subscribe(){return()=>{}},getSnapshot(){return {status:'ready',writable:true,user:{},value:{providers:[{...selection,fallbacks:[]}]}}}}
      const component=window.__nativeBenchmarkSpec.factory().createSettingsComponent(React,{})
      const tree=component({scope})
      function find(node,predicate){
        if(Array.isArray(node)){for(const child of node){const hit=find(child,predicate);if(hit)return hit}}
        else if(node&&typeof node==='object'){if(predicate(node))return node;return find(node.children,predicate)}
      }
      const dialog=find(tree,n=>n.props?.benchmarkModal)
      const cells=find(tree,n=>n.props?.store&&n.props?.row&&typeof n.props.onOpen==='function')
      if(!dialog||!cells)throw Error('native Settings did not own benchmark components')
      const store=dialog.props.store
      const effect=effects.find(fn=>String(fn).includes('store.refresh=refresh'))
      if(!effect)throw Error('native benchmark polling effect is absent')
      states[18]=undefined
      const svgTags=new Set(['svg','path','g','line','text','polygon','circle'])
      function append(parent,node){
        if(node===null||node===undefined||node===false||node===true)return
        if(Array.isArray(node)){node.forEach(child=>append(parent,child));return}
        if(typeof node==='string'||typeof node==='number'){parent.append(document.createTextNode(String(node)));return}
        if(node.type===React.Fragment){append(parent,node.children);return}
        if(typeof node.type==='function'){append(parent,node.type({...node.props,children:node.children}));return}
        const el=svgTags.has(node.type)?document.createElementNS('http://www.w3.org/2000/svg',node.type):document.createElement(node.type)
        for(const [key,value] of Object.entries(node.props||{})){
          if(value===null||value===undefined||key==='key'||key==='ref')continue
          if(key.startsWith('on')&&typeof value==='function'){el.addEventListener(key.slice(2).toLowerCase(),value);continue}
          if(key==='style'){Object.assign(el.style,value);continue}
          if(key==='className'){el.setAttribute('class',value);continue}
          if(key==='disabled'||key==='checked'||key==='hidden'){el[key]=!!value;continue}
          el.setAttribute(key,String(value))
        }
        if(node.type==='dialog')el.setAttribute('open','')
        append(el,node.children)
        parent.append(el)
      }
      function render(){
        const root=document.createElement('main')
        append(root,React.createElement(cells.type,{...cells.props,busy:!!states[19]?.busy}))
        if(states[18])append(root,React.createElement(dialog.type,{...dialog.props,benchmarkModal:states[18],benchmarkOperation:states[19]||{}}))
        document.body.replaceChildren(root)
      }
      const unsubscribe=store.subscribe(schedule)
      const retire=effect()
      ready=true;render()
      return {
        store,
        dispose(){if(disposed)return;disposed=true;dialog.props.onClose();unsubscribe();retire();document.body.replaceChildren()}
      }
    }
  })
  await page.addScriptTag({content:settingsSource})
}
