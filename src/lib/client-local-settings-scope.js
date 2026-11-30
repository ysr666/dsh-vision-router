/** Client-owned ConfigEditor transport. No Loader, DOM, or Host context dependency.
 * Keep this owner serializable for the existing browser startup carrier.
 * The Host remains the authority for revisions, permissions and atomic writes.
 */
export function createLocalSettingsScope({ endpoint, fetchImpl } = {}) {
  function errorOf(value, fallback) {
    var detail = value && value.error;
    var error = new Error(detail && detail.message ? detail.message : fallback);
    if (detail && detail.code) error.code = detail.code;
    if (detail && detail.details !== undefined) error.details = detail.details;
    return error;
  }

  var listeners = new Set();
  var writeTail = Promise.resolve();
  var inFlight;
  var disposed = false;
  var readGeneration = 0;
  var snapshot = Object.freeze({
    status: 'loading', value: undefined, base: undefined, user: undefined,
    revision: undefined, writable: false, mode: 'host'
  });
  function publish(next) {
    if (disposed) return;
    snapshot = Object.freeze(next);
    listeners.forEach(function(listener){ try { listener(); } catch (_) {} });
  }
  function accept(view) {
    if (!view || !view.value || typeof view.value !== 'object' || Array.isArray(view.value)
        || !Number.isInteger(view.revision) || view.revision < 0) {
      throw new Error('Vision Router local settings returned an invalid view');
    }
    publish({
      status: 'ready', value: view.value, base: view.base, user: view.user,
      revision: view.revision, writable: view.writable === true, mode: 'host'
    });
  }
  async function request(method, payload) {
    if (typeof fetchImpl !== 'function') throw new Error('Vision Router local settings transport is unavailable');
    var response = await fetchImpl(endpoint, {
      method: method,
      headers: { accept: 'application/json', ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) },
      cache: 'no-store',
      credentials: 'same-origin',
      ...(method === 'POST' ? { body: JSON.stringify(payload) } : {})
    });
    var body;
    try { body = await response.json(); } catch (_) { body = undefined; }
    if (!response.ok || !body || body.ok !== true) throw errorOf(body, 'Vision Router local settings request failed');
    return body.value;
  }
  function load(restart) {
    if (disposed) return Promise.reject(new Error('Vision Router settings scope is disposed'));
    if (!restart && inFlight) return inFlight;
    var generation = ++readGeneration;
    var task = request('GET').then(function(view){
      if (!disposed && generation === readGeneration) accept(view);
    }, function(error){
      if (disposed || generation !== readGeneration) throw error;
      publish({
        status: 'unavailable', value: undefined, base: undefined, user: undefined,
        revision: undefined, writable: false, mode: 'host', error: error && error.message ? error.message : String(error)
      });
      throw error;
    });
    var held = task.finally(function(){ if (inFlight === held) inFlight = undefined; });
    inFlight = held;
    return held;
  }
  function writeOps(ops) {
    if (!Array.isArray(ops) || ops.length === 0) return Promise.reject(new TypeError('settings operations must be a non-empty array'));
    if (disposed) return Promise.reject(new Error('Vision Router settings scope is disposed'));
    var task = writeTail.then(async function(){
      if (disposed) throw new Error('Vision Router settings scope is disposed');
      if (snapshot.status !== 'ready' || !Number.isInteger(snapshot.revision)) await load(true);
      if (snapshot.status !== 'ready' || !Number.isInteger(snapshot.revision)) throw new Error('Vision Router local settings are not ready');
      if (disposed) throw new Error('Vision Router settings scope is disposed');
      if (!snapshot.writable) throw new Error('Vision Router settings provider is read-only');
      try {
        // One ConfigEditor edit may reload DVR. Keep all fields from one UI
        // Save inside that single Host transaction so a second request cannot
        // get stranded between plugin generations.
        var view = await request('POST', { ops: ops, expectedRevision: snapshot.revision });
        if (!disposed) { readGeneration++; accept(view); }
      } catch (error) {
        try { await load(true); } catch (_) {}
        throw error;
      }
    });
    writeTail = task.catch(function(){});
    return task;
  }
  function planOps(items) {
    if (!Array.isArray(items) || items.length === 0) throw new TypeError('settings plan must be a non-empty array');
    return items.map(function(item){
      if (!item || typeof item.key !== 'string' || item.key.length === 0 || !item.run) {
        throw new TypeError('settings plan item is invalid');
      }
      return item.run.clear
        ? { op: 'unset', path: [item.key] }
        : { op: 'set', path: [item.key], value: item.run.value };
    });
  }
  var scope = {
    getSnapshot: function(){ return snapshot; },
    subscribe: function(listener){
      if (disposed || typeof listener !== 'function') return function(){};
      listeners.add(listener);
      return function(){ listeners.delete(listener); };
    },
    load: function(){ return load(false); },
    reload: function(){ return load(true); },
    set: function(field, value){ return writeOps([{ op: 'set', path: [field], value: value }]); },
    unset: function(field){ return writeOps([{ op: 'unset', path: [field] }]); },
    __visionRouterWritePlan: function(items){ return writeOps(planOps(items)); },
    dispose: async function(){ disposed = true; readGeneration++; listeners.clear(); await Promise.allSettled([inFlight, writeTail].filter(Boolean)); }
  };
  void load(false).catch(function(){});
  return scope;
}
