const DEFAULT_WRAPPER_ROUTE = 'deepseek-vision'
const DEFAULT_CHAIN_ROUTE = 'vision-chain'
const DEEPSEEK_SOURCE = 'deepseek-official'
const AUTO_VISION_SUFFIX = ' + 自动识图'
const OWNERSHIP_PATH = '/_dsh/vision-router/route-ownership'
const OWNERSHIP_MARK = 'data-vision-router-root-ownership'

function routeOf(config, key, fallback) {
  const value = config && typeof config[key] === 'string' ? config[key].trim() : ''
  return value || fallback
}

function hasRoute(llm, route) {
  try {
    return !!llm && typeof llm.registration === 'function' && llm.registration(route) !== undefined
  } catch {
    return false
  }
}

function wrapperSource(route, adapter, config) {
  if (route === routeOf(config, 'wrapperRoute', DEFAULT_WRAPPER_ROUTE)) return DEEPSEEK_SOURCE
  if (!route.endsWith('-vision')) return undefined
  const source = route.slice(0, -'-vision'.length)
  if (!source || source.endsWith('-vision')) return undefined
  try {
    const info = typeof adapter?.providerInfo === 'function' ? adapter.providerInfo(route) : undefined
    return typeof info?.name === 'string' && info.name.endsWith(AUTO_VISION_SUFFIX) ? source : undefined
  } catch {
    return undefined
  }
}

function activeConfig(ctx, fallback) {
  try {
    const settings = ctx?.get?.('settings')
    const value = settings?.get?.('vision-router')
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {}
  return fallback && typeof fallback === 'object' ? fallback : {}
}

function createOwnership() {
  const owned = new Set()
  const wrappers = new Map()
  const registeredAdapters = new Map()
  let revision = 0
  const add = (routes, adapter, config, llm) => {
    let changed = false
    for (const route of routes) {
      // Capture the actual Host registry identity, including any compatibility
      // proxy applied below our registration boundary.
      try { registeredAdapters.set(route, llm?.registration(route)?.adapter ?? adapter) }
      catch { registeredAdapters.delete(route) }
      if (!owned.has(route)) {
        owned.add(route)
        changed = true
      }
      const source = wrapperSource(route, adapter, config)
      if (source !== undefined && wrappers.get(route) !== source) {
        wrappers.set(route, source)
        changed = true
      }
    }
    if (changed) revision += 1
  }
  const remove = (routes) => {
    let changed = false
    for (const route of routes) {
      registeredAdapters.delete(route)
      if (owned.delete(route)) changed = true
      if (wrappers.delete(route)) changed = true
    }
    if (changed) revision += 1
  }
  return {
    owns: (route) => owned.has(route),
    sourceFor: (route) => wrappers.get(route),
    add,
    remove,
    snapshot: (llm) => ({
      revision,
      routes: [...wrappers]
        .filter(([provider, source]) => {
          if (!llm) return true
          try {
            return llm.registration(provider)?.adapter === registeredAdapters.get(provider)
              && registeredAdapters.has(provider) && hasRoute(llm, source)
          } catch { return false }
        })
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([provider, source]) => ({ provider, source })),
    }),
  }
}

function projectedConfig(value, llm, ownership) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const next = { ...value }
  let changed = false
  for (const [key, fallback] of [
    ['wrapperRoute', DEFAULT_WRAPPER_ROUTE],
    ['chainRoute', DEFAULT_CHAIN_ROUTE],
  ]) {
    const route = routeOf(value, key, fallback)
    if (hasRoute(llm, route) && !ownership.owns(route)) {
      next[key] = ''
      changed = true
    }
  }
  return changed ? next : value
}

function scopeView(scope, llm, ownership) {
  if (!scope || typeof scope !== 'object') return scope
  return new Proxy(scope, {
    get(target, property) {
      if (property === 'get') {
        const get = Reflect.get(target, property, target)
        return typeof get !== 'function'
          ? get
          : (...args) => projectedConfig(get.apply(target, args), llm, ownership)
      }
      if (property === 'watch') {
        const watch = Reflect.get(target, property, target)
        return typeof watch !== 'function'
          ? watch
          : (callback, ...rest) => watch.call(
              target,
              (value, ...tail) =>
                typeof callback === 'function'
                  ? callback(projectedConfig(value, llm, ownership), ...tail)
                  : undefined,
              ...rest,
            )
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

function settingsView(settings, llm, ownership) {
  if (!settings || typeof settings !== 'object') return settings
  return new Proxy(settings, {
    get(target, property) {
      if (property === 'get') {
        const get = Reflect.get(target, property, target)
        return typeof get !== 'function'
          ? get
          : (namespace, ...rest) => {
              const value = get.call(target, namespace, ...rest)
              return namespace === 'vision-router'
                ? projectedConfig(value, llm, ownership)
                : value
            }
      }
      if (property === 'register') {
        const register = Reflect.get(target, property, target)
        return typeof register !== 'function'
          ? register
          : (namespace, ...rest) => {
              const scope = register.call(target, namespace, ...rest)
              return namespace === 'vision-router' ? scopeView(scope, llm, ownership) : scope
            }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

function contextView(ctx, fallbackConfig, ownership) {
  const realLlm = ctx?.llm
  if (!ctx || typeof ctx !== 'object' || !realLlm || typeof realLlm !== 'object') return ctx
  let root
  const current = () => activeConfig(root ?? ctx, fallbackConfig)
  const llm = new Proxy(realLlm, {
    get(target, property) {
      if (property === 'registerAdapter') {
        const register = Reflect.get(target, property, target)
        return typeof register !== 'function'
          ? register
          : (routes, adapter) => {
              const normalized = (Array.isArray(routes) ? routes : [routes]).map(String)
              const handle = register.call(target, normalized, adapter)
              let held = new Set(normalized)
              ownership.add(held, adapter, current(), target)
              const dispose = () => {
                try {
                  return handle()
                } finally {
                  ownership.remove(held)
                  held = new Set()
                }
              }
              if (typeof handle?.replace === 'function') {
                dispose.replace = (next) => {
                  const normalizedNext = Array.isArray(next) ? next.map(String) : []
                  handle.replace(normalizedNext)
                  ownership.remove(held)
                  held = new Set(normalizedNext)
                  ownership.add(held, adapter, current(), target)
                }
              }
              return dispose
            }
      }
      if (property === 'listProviders') {
        const list = Reflect.get(target, property, target)
        return typeof list !== 'function'
          ? list
          : (...args) => {
              const providers = list.apply(target, args)
              if (!Array.isArray(providers)) return providers
              const wrapper = routeOf(current(), 'wrapperRoute', DEFAULT_WRAPPER_ROUTE)
              if (!hasRoute(target, wrapper) || ownership.owns(wrapper)) return providers
              return providers.filter((entry) => entry?.id !== wrapper)
            }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

  const view = (target) => new Proxy(target, {
    get(object, property) {
      if (property === 'llm') return llm
      if (property === 'settings') {
        return settingsView(Reflect.get(object, property, object), llm, ownership)
      }
      if (property === 'get') {
        const get = Reflect.get(object, property, object)
        return typeof get !== 'function'
          ? get
          : (name, ...rest) => {
              if (name === 'llm') return llm
              const value = get.call(object, name, ...rest)
              return name === 'settings' ? settingsView(value, llm, ownership) : value
            }
      }
      if (property === 'inject') {
        const inject = Reflect.get(object, property, object)
        return typeof inject !== 'function'
          ? inject
          : (deps, callback, ...rest) => inject.call(
              object,
              deps,
              typeof callback === 'function' ? (scope) => callback(view(scope)) : callback,
              ...rest,
            )
      }
      const value = Reflect.get(object, property, object)
      return typeof value === 'function' ? value.bind(object) : value
    },
  })
  root = view(ctx)
  return root
}

const CLIENT_PRELUDE = String.raw`(function(){
  if (window.__dshVisionRouterRootHardening) return;
  var snapshot = { revision: 0, routes: new Map() };
  var listeners = new Set();
  var pending = new WeakMap();
  var recoveries = new WeakMap();
  var selectionGenerations = new WeakMap();
  var inFlight = null;
  var refreshedAt = 0;
  var refreshTimer;
  // A Host topology update can finish after the last directory/settings
  // publication. Keep the read-only ownership view convergent while a client
  // actually observes it; stop the timer when the last observer leaves.
  function scheduleObservedRefresh(){
    if (!listeners.size || refreshTimer !== undefined || typeof window.setTimeout !== 'function') return;
    refreshTimer = window.setTimeout(function(){
      refreshTimer = undefined;
      if (!listeners.size) return;
      void refresh(true).finally(scheduleObservedRefresh);
    }, 1000);
  }
  function emit(){ listeners.forEach(function(fn){ try { fn(); } catch (_) {} }); }
  function refresh(force){
    var now = Date.now();
    if (!force && now - refreshedAt < 250) return inFlight || Promise.resolve(snapshot);
    if (inFlight) return inFlight;
    var fetchImpl = window && typeof window.fetch === 'function' ? window.fetch.bind(window) : undefined;
    if (!fetchImpl) return Promise.resolve(snapshot);
    refreshedAt = now;
    inFlight = Promise.resolve(fetchImpl('${OWNERSHIP_PATH}', { credentials: 'same-origin', cache: 'no-store' }))
      .then(function(res){ if (!res || !res.ok) throw new Error('ownership unavailable'); return res.json(); })
      .then(function(value){
        var routes = new Map();
        if (value && Array.isArray(value.routes)) value.routes.forEach(function(entry){
          if (entry && typeof entry.provider === 'string' && typeof entry.source === 'string') routes.set(entry.provider, entry.source);
        });
        var revision = Number.isFinite(value && value.revision) ? value.revision : 0;
        var changed = revision !== snapshot.revision || JSON.stringify(Array.from(routes)) !== JSON.stringify(Array.from(snapshot.routes));
        // React useSyncExternalStore requires referentially stable snapshots
        // when the external value has not changed.
        if (changed) {
          snapshot = { revision: revision, routes: routes };
          emit();
        }
        return snapshot;
      }, function(){
        // A retired plugin or a replaced route must never remain hidden on
        // stale evidence. Failure is not proof of ownership; fail open.
        if (snapshot.routes.size) {
          snapshot = { revision: 0, routes: new Map() };
          emit();
        }
        return snapshot;
      })
      .finally(function(){ inFlight = null; });
    return inFlight;
  }
  function recoveryFor(directory){
    var state = recoveries.get(directory);
    if (state) return state;
    var error = null;
    var subs = new Set();
    state = {
      getSnapshot: function(){ return error; },
      subscribe: function(fn){ subs.add(fn); return function(){ subs.delete(fn); }; },
      fail: function(value){
        error = value instanceof Error ? value : new Error(String(value || 'model operation failed'));
        subs.forEach(function(fn){ try { fn(); } catch (_) {} });
      },
      clear: function(){
        if (error === null) return;
        error = null;
        subs.forEach(function(fn){ try { fn(); } catch (_) {} });
      }
    };
    recoveries.set(directory, state);
    return state;
  }
  // Desktop may render an enabled Vision control before the Host's model
  // directory finishes its first hydration. A click in that window must be
  // deferred, not sent to an unready ModelDirectory (where it can be lost).
  // The subscription is read-only; it never performs a model selection.
  function waitForDirectoryReady(directory){
    var store = directory && directory.store;
    if (!store || typeof store.getSnapshot !== 'function') return undefined;
    var initial = store.getSnapshot();
    if (!initial || (initial.status !== 'idle' && initial.status !== 'loading')) return undefined;
    if (typeof store.subscribe !== 'function') return Promise.reject(new Error('ModelDirectory cannot observe initial readiness'));
    return new Promise(function(resolve, reject){
      var done = false;
      var unlisten;
      var timer;
      function finish(error){
        if (done) return;
        done = true;
        if (timer !== undefined) window.clearTimeout(timer);
        if (typeof unlisten === 'function') unlisten();
        if (error) reject(error);
        else resolve();
      }
      function inspect(){
        if (done) return;
        var next;
        try { next = store.getSnapshot(); }
        catch (error) { finish(error); return; }
        if (next && next.status === 'error') {
          finish(new Error('ModelDirectory failed initial hydration'));
        } else if (!next || (next.status !== 'loading' && next.status !== 'idle')) {
          finish();
        }
      }
      try {
        unlisten = store.subscribe(inspect);
        // Some store adapters synchronously publish their current snapshot
        // during subscribe. In that case finish() ran before unlisten was
        // assigned; release the now-available disposer without starting a
        // stray timeout or leaving an orphan observer behind.
        if (done) {
          if (typeof unlisten === 'function') unlisten();
          return;
        }
        timer = window.setTimeout(function(){
          finish(new Error('ModelDirectory initial hydration timed out'));
        }, 15000);
        inspect();
      } catch (error) {
        finish(error);
      }
    });
  }
  // The Host may be replacing the DVR fiber while its last catalog is still
  // displayed. Do not dispatch an ON selection on stale ownership. Wait for
  // the exact owned target, never for an arbitrary suffix or alternate model.
  // Only read-only preflight is repeated; the actual selection is submitted
  // at most once. OFF uses the ordinary Host source route without this gate.
  async function waitForOwnedTarget(directory, selection, from, current){
    var deadline = Date.now() + 5000;
    while (current()) {
      var state = directory.store && directory.store.getSnapshot();
      var selected = state && state.current;
      if (!selected || selected.provider !== from.provider || selected.model !== from.model ||
          (selected.reasoningEffort || null) !== (from.reasoningEffort || null)) {
        return false;
      }
      var fresh;
      var timer;
      var controller = typeof window.AbortController === 'function' ? new window.AbortController() : null;
      try {
        var read = Promise.resolve().then(function(){
          return window.fetch('/_dsh/vision-router/route-ownership', {
            credentials: 'same-origin', cache: 'no-store',
            ...(controller ? { signal: controller.signal } : {})
          });
        }).then(function(response){ return response && response.ok ? response.json() : undefined; });
        var timeout = new Promise(function(resolve){
          timer = window.setTimeout(function(){
            if (controller) controller.abort();
            resolve(undefined);
          }, Math.max(1, Math.min(1000, deadline - Date.now())));
        });
        fresh = await Promise.race([read, timeout]);
      } catch (_) {}
      finally { if (timer !== undefined) window.clearTimeout(timer); }
      if (!current()) return false;
      state = directory.store && directory.store.getSnapshot();
      selected = state && state.current;
      if (!selected || selected.provider !== from.provider || selected.model !== from.model ||
          (selected.reasoningEffort || null) !== (from.reasoningEffort || null)) return false;
      var owned = fresh && Array.isArray(fresh.routes) && fresh.routes.some(function(row){
        return row && row.provider === selection.provider && row.source === from.provider;
      });
      if (owned && state.status === 'ready') return true;
      if (Date.now() >= deadline) break;
      await new Promise(function(resolve){ window.setTimeout(resolve, 100); });
    }
    return false;
  }
  function select(directory, selection, from){
    var key = JSON.stringify(selection || {});
    var held = pending.get(directory);
    if (held && held.key === key) return held.promise;
    var generation = (selectionGenerations.get(directory) || 0) + 1;
    selectionGenerations.set(directory, generation);
    var current = function(){ return selectionGenerations.get(directory) === generation; };
    var recovery = recoveryFor(directory);
    recovery.clear();
    var promise = Promise.resolve().then(function(){
      var hydration = waitForDirectoryReady(directory);
      // Only supersede an unsubmitted click awaiting initial hydration.
      // Already-ready Hosts must retain their existing concurrent dispatch
      // semantics; generation fencing applies to COMPLETION, not submission.
      var submit = function(){
        if (!current()) return { ok: false, error: { code: 'selection/superseded' } };
        if (!from) return directory.select(selection);
        return waitForOwnedTarget(directory, selection, from, current).then(function(ready){
          if (!current()) return { ok: false, error: { code: 'selection/superseded' } };
          if (!ready) return { ok: false, error: { code: 'vision/route-unavailable', message: 'Vision route is not ready or the model selection changed.' } };
          return directory.select(selection);
        });
      };
      if (!hydration) return from ? submit() : directory.select(selection);
      return hydration.then(submit);
    }).then(
      function(value){
        if (!current()) return value;
        if (value && value.ok === false) {
          var failure = value.error;
          var message = failure && failure.message
            ? String(failure.message)
            : String(failure || 'model operation failed');
          if (failure && failure.code) message = String(failure.code) + ': ' + message;
          recovery.fail(new Error(message));
          return value;
        }
        recovery.clear();
        return value;
      },
      function(error){ if (current()) recovery.fail(error); throw error; }
    );
    pending.set(directory, { key: key, promise: promise, generation: generation });
    promise.finally(function(){
      var latest = pending.get(directory);
      if (latest && latest.promise === promise) pending.delete(directory);
    }).catch(function(){});
    return promise;
  }
  var api = {
    sourceFor: function(provider){ void refresh(false); return snapshot.routes.get(provider); },
    getSnapshot: function(){ return snapshot; },
    subscribe: function(fn){
      listeners.add(fn);
      void refresh(true);
      scheduleObservedRefresh();
      return function(){
        listeners.delete(fn);
        if (!listeners.size && refreshTimer !== undefined) {
          window.clearTimeout(refreshTimer);
          refreshTimer = undefined;
        }
      };
    },
    refresh: refresh,
    recoveryFor: recoveryFor,
    select: select
  };
  Object.defineProperty(window, '__dshVisionRouterRootHardening', { value: api, configurable: false, writable: false });
  void refresh(true);
})();`

function replaceAll(source, before, after) {
  let result = source.includes(before) ? source.split(before).join(after) : source
  // Windows git checkouts can put CRLF inside injected client-source template
  // literals. Match only the same owned seam with CRLF; do not normalize or
  // rewrite the surrounding HTML or any unrelated plugin's source.
  if (before.includes('\n')) {
    const windowsBefore = before.replaceAll('\n', '\r\n')
    if (result.includes(windowsBefore)) result = result.split(windowsBefore).join(after)
  }
  return result
}

export function hardenVisionClientSource(source) {
  if (typeof source !== 'string') return source
  let next = source

  next = replaceAll(
    next,
    `        var result = originalCreate.apply(this, arguments);\n        patchLoader(loader);\n        return result;`,
    `        var result = originalCreate.apply(this, arguments);\n        patchLoader(loader);\n        if (result && result !== loader) patchLoader(result);\n        return result;`,
  )

  next = replaceAll(
    next,
    `    if (window.__ModuleLoader__) {\n      patchLoader(window.__ModuleLoader__);\n      return;\n    }\n    var descriptor = Object.getOwnPropertyDescriptor(window, '__ModuleLoader__');\n    if (descriptor && descriptor.configurable === false) return;\n    var stored;\n    Object.defineProperty(window, '__ModuleLoader__', {\n      configurable: true,\n      enumerable: true,\n      get: function(){ return stored; },\n      set: function(value) {\n        stored = value;\n        patchLoader(value);\n        Object.defineProperty(window, '__ModuleLoader__', {\n          configurable: true,\n          enumerable: true,\n          writable: true,\n          value: stored\n        });\n      }\n    });`,
    `    var descriptor = Object.getOwnPropertyDescriptor(window, '__ModuleLoader__');\n    var stored = window.__ModuleLoader__;\n    if (stored) patchLoader(stored);\n    if (descriptor && descriptor.configurable === false) return;\n    Object.defineProperty(window, '__ModuleLoader__', {\n      configurable: true,\n      enumerable: true,\n      get: function(){ return stored; },\n      set: function(value) { stored = value; patchLoader(value); }\n    });`,
  )

  next = replaceAll(
    next,
    `    try {\n      if (Array.isArray(plugin.inject) && !plugin.inject.includes('settingsScope')) {\n        plugin.inject = plugin.inject.concat('settingsScope');\n      }\n    } catch (_) {}\n`,
    '',
  )

  next = replaceAll(
    next,
    `    try {
      if (!shared && Array.isArray(plugin.inject) && !plugin.inject.includes('settingsScope')) {
        plugin.inject = plugin.inject.concat('settingsScope');
      }
    } catch (_) {}\n`,
    '',
  )

  next = replaceAll(
    next,
    `function visionModeOwnedTwin(groups, sourceProvider, twinProvider, modelId, config) {\n  if (twinProvider !== \`${'${sourceProvider}'}-vision\`) return false`,
    `function visionModeOwnedTwin(groups, sourceProvider, twinProvider, modelId, config) {\n  var ownership = window.__dshVisionRouterRootHardening;\n  if (!ownership || ownership.sourceFor(twinProvider) !== sourceProvider) return false;\n  if (twinProvider !== \`${'${sourceProvider}'}-vision\`) return false`,
  )

  next = replaceAll(
    next,
    `function visionModeWrapperRoute(groups, config, modelId) {\n  const configured = visionModeConfiguredWrapperRoute(config)`,
    `function visionModeWrapperRoute(groups, config, modelId) {\n  var ownership = window.__dshVisionRouterRootHardening;\n  if (ownership) {\n    var owned = Array.isArray(groups) ? groups.filter(function(group){ return group && ownership.sourceFor(group.id) === VISION_MODE_WRAPPER_SOURCE && visionModeHasModel(group, modelId); }) : [];\n    return owned.length === 1 ? owned[0].id : undefined;\n  }\n  const configured = visionModeConfiguredWrapperRoute(config)`,
  )

  next = replaceAll(
    next,
    `function visionModeOwnedWrapper(groups, wrapperRoute, modelId) {\n  if (typeof wrapperRoute !== 'string' || wrapperRoute === '') return false`,
    `function visionModeOwnedWrapper(groups, wrapperRoute, modelId) {\n  var ownership = window.__dshVisionRouterRootHardening;\n  if (!ownership || ownership.sourceFor(wrapperRoute) !== VISION_MODE_WRAPPER_SOURCE) return false;\n  if (typeof wrapperRoute !== 'string' || wrapperRoute === '') return false`,
  )

  // #888 renamed pair to livePair and moved it after the native observation.
  // Match the live seam, not the retired adjacent settings/pair block.
  next = replaceAll(
    next,
    `        var livePair = resolveVisionModePair(state.groups, state.current, visionConfig);`,
    `        var rootHardening = window.__dshVisionRouterRootHardening;\n        React.useSyncExternalStore(\n          rootHardening ? rootHardening.subscribe : function(){ return function(){}; },\n          rootHardening ? rootHardening.getSnapshot : function(){ return null; }\n        );\n        var livePair = resolveVisionModePair(state.groups, state.current, visionConfig);`,
  )

  next = replaceAll(
    next,
    `        var busy = state.status === 'selecting';\n        var loading = state.status === 'idle' || state.status === 'loading';`,
    `        var busy = state.status === 'selecting' && !recoveryError;\n        var loading = (state.status === 'idle' || state.status === 'loading') && !recoveryError;`,
  )

  next = replaceAll(
    next,
    `          var message = latest && typeof latest.error === 'string' && latest.error !== ''\n            ? latest.error\n            : t('failedUnknown');`,
    `          var recoveryStore = typeof recovery === 'undefined' ? null : recovery;\n          if (!recoveryStore && typeof window !== 'undefined') {\n            var hardening = window.__dshVisionRouterRootHardening;\n            if (hardening && typeof hardening.recoveryFor === 'function') recoveryStore = hardening.recoveryFor(directory);\n          }\n          var recovered = recoveryStore && typeof recoveryStore.getSnapshot === 'function' ? recoveryStore.getSnapshot() : null;\n          var message = latest && typeof latest.error === 'string' && latest.error !== ''\n            ? latest.error\n            : recovered && recovered.message ? recovered.message : t('failedUnknown');`,
  )

  next = replaceAll(next, 'select: function(selection) {', 'select: function(selection, from) {')
  next = replaceAll(next, 'pending = props.select(target);',
    'pending = props.select(target, pair.mode === "off" ? state.current : undefined);')

  next = replaceAll(
    next,
    `                  try {\n                    return Promise.resolve(directory.select(selection)).then(\n                      function(result){ return !result || result.ok !== false; },\n                      function(){ return false; }\n                    );\n                  } catch (_) {\n                    return Promise.resolve(false);\n                  }`,
    `                  var hardening = window.__dshVisionRouterRootHardening;\n                  var operation;\n                  try { operation = hardening ? hardening.select(directory, selection, from) : Promise.resolve(directory.select(selection)); }\n                  catch (_) { return Promise.resolve(false); }\n                  return Promise.resolve(operation).then(function(result){ return !result || result.ok !== false; }, function(){ return false; });`,
  )

  next = replaceAll(
    next,
    `function visionPresentationSourceForGroup(groups, target, config) {\n  return visionPresentationConfiguredWrapperSource(groups, target, config) ??\n    visionPresentationGeneratedTwinSource(groups, target, config)\n}`,
    `function visionPresentationSourceForGroup(groups, target, config) {\n  var ownership = window.__dshVisionRouterRootHardening;\n  var sourceProvider = ownership && target ? ownership.sourceFor(target.id) : undefined;\n  if (!sourceProvider) return undefined;\n  var source = visionPresentationGroup(groups, sourceProvider);\n  return source && visionPresentationAllModelsMirrored(source, target) ? sourceProvider : undefined;\n}`,
  )

  next = replaceAll(next, `  if (!config || typeof config !== 'object') return hidden\n`, '')
  next = replaceAll(
    next,
    `  if (!config || typeof config !== 'object') return state\n\n  const sourceByHiddenProvider`,
    `\n  const sourceByHiddenProvider`,
  )
  next = replaceAll(
    next,
    `  if (!config || typeof config !== 'object') return selection\n  const current`,
    `  const current`,
  )

  next = replaceAll(next, `function wrapStore(store, settings) {`, `function wrapStore(store, settings, recovery) {`)
  // A synthetic recovery snapshot must retain referential identity until
  // its Host source snapshot or recovery error actually changes. Otherwise
  // React's useSyncExternalStore sees a new snapshot on every read and can
  // enter a maximum-update-depth loop after a failed select + catalog refresh.
  next = replaceAll(
    next,
    `    var lastProjected;\n    function getSnapshot() {`,
    `    var lastProjected;\n    var lastRecoverySource;\n    var lastRecoveryError;\n    var lastRecoveryRaw;\n    function getSnapshot() {`,
  )
  next = replaceAll(
    next,
    `      var raw = typeof store.getSnapshot === 'function' ? store.getSnapshot() : undefined;\n      var config = currentVisionConfig(settings);`,
    `      var raw = typeof store.getSnapshot === 'function' ? store.getSnapshot() : undefined;\n      var recovered = recovery && typeof recovery.getSnapshot === 'function' ? recovery.getSnapshot() : null;\n      if (recovered && raw && (raw.status === 'selecting' || raw.status === 'loading')) {\n        if (raw !== lastRecoverySource || recovered !== lastRecoveryError) {\n          lastRecoverySource = raw;\n          lastRecoveryError = recovered;\n          lastRecoveryRaw = Object.assign({}, raw, { status: 'error', error: recovered.message || String(recovered) });\n        }\n        raw = lastRecoveryRaw;\n      }\n      var config = currentVisionConfig(settings);`,
  )
  next = replaceAll(
    next,
    `        if (settings && typeof settings.subscribe === 'function') stops.push(settings.subscribe(listener));`,
    `        if (settings && typeof settings.subscribe === 'function') stops.push(settings.subscribe(listener));\n        if (recovery && typeof recovery.subscribe === 'function') stops.push(recovery.subscribe(listener));\n        var hardening = window.__dshVisionRouterRootHardening;\n        if (hardening) stops.push(hardening.subscribe(listener));`,
  )
  next = replaceAll(
    next,
    `    var store = wrapStore(directory.store, settings);`,
    `    var hardening = window.__dshVisionRouterRootHardening;\n    var recovery = hardening ? hardening.recoveryFor(directory) : undefined;\n    var store = wrapStore(directory.store, settings, recovery);`,
  )

  return next
}

// Only DVR-owned carriers may be rewritten. Other plugins can register
// arbitrary index-injection scripts with identical helper source text; editing
// those scripts silently changes their behavior and can break Desktop boot.
const OWNED_STRUCTURED_SCRIPT = /^\s*\/\*\s*data-vision-router-[a-z0-9:-]+\s*\*\//
const OWNED_HTML_SCRIPT = /(<script\s+data-vision-router-[a-z0-9:-]+>)([\s\S]*?)(<\/script\s*>)/gi

function hardenOwnedClientHtml(html) {
  return html.replace(OWNED_HTML_SCRIPT, (_match, opening, source, closing) =>
    `${opening}${hardenVisionClientSource(source)}${closing}`)
}

export function hardenVisionToggleHtml(html) {
  if (typeof html !== 'string') return html
  let next = hardenOwnedClientHtml(html)

  if (!next.includes(OWNERSHIP_MARK)) {
    const safe = CLIENT_PRELUDE.replace(/<\/script/gi, '<\\/script')
    const script = `<script ${OWNERSHIP_MARK}>${safe}</script>`
    const closeHead = next.indexOf('</head>')
    next = closeHead === -1
      ? `${next}${script}`
      : `${next.slice(0, closeHead)}${script}${next.slice(closeHead)}`
  }
  return next
}

function sendSnapshot(res, ownership, llm) {
  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(ownership.snapshot(llm)))
}

export function createVisionToggleRootHardening(ctx, config = {}) {
  const ownership = createOwnership()
  const hardenedCtx = contextView(ctx, config, ownership)
  return {
    ctx: hardenedCtx,
    config: projectedConfig(config, ctx?.llm, ownership),
    ownership,
    installClientBoundary() {
      hardenedCtx?.inject?.(['webServer'], (webCtx) => {
        webCtx.effect(
          () => webCtx.webServer.register({
            kind: 'exact',
            path: OWNERSHIP_PATH,
            handler(req, res) {
              if (req.method !== 'GET') {
                res.setHeader('Allow', 'GET')
                res.writeHead(405)
                res.end()
                return
              }
              sendSnapshot(res, ownership, ctx?.llm)
            },
          }),
          'vision-router: route ownership',
        )
        if (typeof webCtx.on === 'function') {
          webCtx.on('webserver/index-inject', (table) => {
            if (!Array.isArray(table)) return
            for (const row of table) {
              if (row?.kind === 'script' && typeof row.text === 'string'
                  && OWNED_STRUCTURED_SCRIPT.test(row.text)) {
                row.text = hardenVisionClientSource(row.text)
              }
            }
            const signature = `/* ${OWNERSHIP_MARK} */`
            if (!table.some((row) => row?.kind === 'script' && typeof row.text === 'string' && row.text.includes(signature))) {
              table.push({
                kind: 'script',
                placement: 'head',
                text: `${signature}\n${CLIENT_PRELUDE}`,
              })
            }
          })
        }
        if (typeof webCtx.webServer?.tapIndex === 'function') {
          webCtx.effect(
            () => webCtx.webServer.tapIndex(hardenVisionToggleHtml),
            'vision-router: vision toggle root hardening',
          )
        }
      })
    },
  }
}
