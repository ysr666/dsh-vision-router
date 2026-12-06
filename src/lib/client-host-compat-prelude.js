import { injectClientCarrierHtml, installClientScriptCarriers } from './client-script-carrier.js'

const CLIENT_HOST_COMPAT_MARK = 'data-vision-router-host-compat'

/**
 * Client-side Host compatibility shim for the hand-maintained Vision Router
 * settings factory.
 *
 * DSH 0.1.2 moved model-catalog ownership from the legacy
 * `connection.api.llm.models()` facade to `remote.session.modelCatalog()` and
 * renamed the forwarded credential invalidation event. DSH 0.2.3-alpha.3+
 * moved the catalog to `remote.models.catalog()`. Keep the old client
 * factory unchanged: when (and only when) the new Host capability exists,
 * expose a tiny compatibility view of those two seams to that one factory.
 * Old rc.6/rc.7/rc.8 clients see their original Connection and Remote objects
 * byte-for-byte because the capability probe fails closed.
 */
export const CLIENT_HOST_COMPAT_PRELUDE = String.raw`(function(){
  'use strict';
  var TARGET = 'dsh-vision-router';
  var LEGACY_CREDENTIAL_EVENT = 'credentials/updated';
  var HOST_CREDENTIAL_EVENT = 'credentials/reference-updated';

  function readCatalogMethod(readService, method) {
    try {
      var service = readService();
      var fn = service && service[method];
      return typeof fn === 'function' ? fn.bind(service) : undefined;
    } catch (_) {
      return undefined;
    }
  }

  function catalogReader(ctx, namespace, method) {
    // Select the reviewed access path for this activation, not an instance
    // of the service. Each request must use the current receiver on that
    // path. A withdrawn service must not trigger an alternate RPC retry.
    var readers = [
      function() { return ctx && typeof ctx.get === 'function' ? ctx.get('remote.' + namespace) : undefined; },
      function() { return ctx.remote && ctx.remote[namespace]; }
    ];
    for (var i = 0; i < readers.length; i++) {
      var read = readers[i];
      if (readCatalogMethod(read, method)) {
        return function() {
          var invoke = readCatalogMethod(read, method);
          if (!invoke) throw new Error('Host model catalog is no longer available');
          return invoke();
        };
      }
    }
    return undefined;
  }

  function resolveHostCatalog(ctx) {
    return catalogReader(ctx, 'models', 'catalog')
      || catalogReader(ctx, 'session', 'modelCatalog');
  }

  function wrapCatalogResult(value) {
    // The alpha Host returns ConnectionRpcResult<ModelCatalog>. The legacy
    // factory already understands the older { result: RpcResult } envelope, so
    // adapt only that carrier shape and leave future direct values untouched.
    if (value && typeof value === 'object' && typeof value.ok === 'boolean') {
      return { result: value };
    }
    return value;
  }

  function catalogModels(catalog) {
    return function models() {
      return Promise.resolve().then(catalog).then(wrapCatalogResult);
    };
  }

  function compatibleApi(originalApi, catalog) {
    var originalLlm = originalApi && originalApi.llm;
    var llm = originalLlm && (typeof originalLlm === 'object' || typeof originalLlm === 'function')
      ? new Proxy(originalLlm, {
          get: function(target, property) {
            if (property === 'models') return catalogModels(catalog);
            var value = Reflect.get(target, property, target);
            return typeof value === 'function' ? value.bind(target) : value;
          }
        })
      : { models: catalogModels(catalog) };
    if (originalApi && (typeof originalApi === 'object' || typeof originalApi === 'function')) {
      return new Proxy(originalApi, {
        get: function(target, property) {
          if (property === 'llm') return llm;
          var value = Reflect.get(target, property, target);
          return typeof value === 'function' ? value.bind(target) : value;
        }
      });
    }
    return { llm: llm };
  }

  function compatibleConnection(connection, catalog) {
    if (!catalog) return connection;
    if (!connection || (typeof connection !== 'object' && typeof connection !== 'function')) return connection;
    var api = compatibleApi(connection.api, catalog);
    return new Proxy(connection, {
      get: function(target, property) {
        if (property === 'api') return api;
        var value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
    });
  }

  function compatibleRemote(remote, catalog) {
    if (!catalog) return remote;
    if (!remote || (typeof remote !== 'object' && typeof remote !== 'function')) return remote;
    return new Proxy(remote, {
      get: function(target, property) {
        if (property === '$on') {
          var subscribe = Reflect.get(target, property, target);
          if (typeof subscribe !== 'function') return subscribe;
          return function(event, listener) {
            var args = Array.prototype.slice.call(arguments);
            if (event === LEGACY_CREDENTIAL_EVENT) args[0] = HOST_CREDENTIAL_EVENT;
            return subscribe.apply(target, args);
          };
        }
        var value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
    });
  }

  function patchCanonicalImageCopy(namespace, dictionaries) {
    if (namespace !== 'vision-router' || !dictionaries || typeof dictionaries !== 'object') return dictionaries;
    var next = Object.assign({}, dictionaries);
    if (next.zh && typeof next.zh === 'object') {
      next.zh = Object.assign({}, next.zh, {
        hintInstantDescribe: '会话日志保留 Host 持久化后的图片；像素工具以这份 canonical 图片为坐标与像素事实源。',
        openPresentedImage: '点击查看图片',
        openNamedImage: '查看图片：{name}'
      });
    }
    if (next.en && typeof next.en === 'object') {
      next.en = Object.assign({}, next.en, {
        hintInstantDescribe: 'The session log keeps the Host-persisted image; pixel tools use that canonical image as their coordinate and pixel source of truth.',
        openPresentedImage: 'Open image',
        openNamedImage: 'Open image: {name}'
      });
    }
    return next;
  }

  function compatibleLocale(locale) {
    if (!locale || (typeof locale !== 'object' && typeof locale !== 'function')) return locale;
    return new Proxy(locale, {
      get: function(target, property) {
        if (property === 'register') {
          var register = Reflect.get(target, property, target);
          if (typeof register !== 'function') return register;
          return function(namespace, dictionaries) {
            var args = Array.prototype.slice.call(arguments);
            args[1] = patchCanonicalImageCopy(namespace, dictionaries);
            return register.apply(target, args);
          };
        }
        var value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
    });
  }

  function compatibleContext(ctx) {
    if (!ctx || typeof ctx !== 'object' || typeof Proxy !== 'function') return ctx;
    var catalog = resolveHostCatalog(ctx);
    var remote = compatibleRemote(ctx.remote, catalog);
    var locale = compatibleLocale(ctx.locale);
    return new Proxy(ctx, {
      get: function(target, property) {
        if (property === 'remote') return remote;
        if (property === 'locale') return locale;
        if (property === 'get') {
          var get = Reflect.get(target, property, target);
          if (typeof get !== 'function') return get;
          return function(name) {
            var value = get.call(target, name);
            return name === 'connection' ? compatibleConnection(value, catalog) : value;
          };
        }
        var value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
    });
  }

  function decorate(plugin) {
    if (!plugin || typeof plugin !== 'object' || typeof plugin.apply !== 'function') return plugin;
    if (plugin.apply.__visionRouterHostCompat) return plugin;
    var originalApply = plugin.apply;
    function apply(ctx) {
      var args = Array.prototype.slice.call(arguments);
      args[0] = compatibleContext(ctx);
      return originalApply.apply(this, args);
    }
    try { Object.defineProperty(apply, '__visionRouterHostCompat', { value: true }); } catch (_) {}
    plugin.apply = apply;
    return plugin;
  }

  function patchLoader(loader) {
    if (!loader || (typeof loader !== 'object' && typeof loader !== 'function')) return;
    if (typeof loader.load === 'function' && !loader.load.__visionRouterHostCompat) {
      var originalLoad = loader.load;
      function load(spec) {
        if (spec && spec.id === TARGET && typeof spec.factory === 'function') {
          var factory = spec.factory;
          spec = Object.assign({}, spec, {
            factory: function(require) { return decorate(factory(require)); }
          });
        }
        return originalLoad.call(this, spec);
      }
      try { Object.defineProperty(load, '__visionRouterHostCompat', { value: true }); } catch (_) {}
      loader.load = load;
    }
    if (typeof loader.create === 'function' && !loader.create.__visionRouterHostCompat) {
      var originalCreate = loader.create;
      function create() {
        var result = originalCreate.apply(this, arguments);
        patchLoader(loader);
        return result;
      }
      try { Object.defineProperty(create, '__visionRouterHostCompat', { value: true }); } catch (_) {}
      loader.create = create;
    }
  }

  function install() {
    if (window.__ModuleLoader__) {
      patchLoader(window.__ModuleLoader__);
      return;
    }
    var descriptor = Object.getOwnPropertyDescriptor(window, '__ModuleLoader__');
    if (descriptor && descriptor.configurable === false) return;
    var stored;
    Object.defineProperty(window, '__ModuleLoader__', {
      configurable: true,
      enumerable: true,
      get: function(){ return stored; },
      set: function(value) {
        stored = value;
        patchLoader(value);
        Object.defineProperty(window, '__ModuleLoader__', {
          configurable: true,
          enumerable: true,
          writable: true,
          value: stored
        });
      }
    });
  }

  install();
})();`

export function injectClientHostCompatibility(html) {
  return injectClientCarrierHtml(html, CLIENT_HOST_COMPAT_MARK, CLIENT_HOST_COMPAT_PRELUDE)
}

export function installClientHostCompatibility(ctx) {
  installClientScriptCarriers(ctx, {
    marker: CLIENT_HOST_COMPAT_MARK,
    prelude: CLIENT_HOST_COMPAT_PRELUDE,
    label: 'vision-router: client Host compatibility',
    injectHtml: injectClientHostCompatibility,
  })
}
