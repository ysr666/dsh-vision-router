/**
 * Compatibility boundary for remote Settings.
 *
 * Remote write access is enabled only by the device owner through the local
 * Host setting. Merely opening Settings from a remote session must never
 * trigger a prompt or silently turn that permission on. The historical
 * authorize endpoint remains server-side for explicitly initiated legacy
 * callers, but this browser shim does not invoke it.
 *
 * This function is serialized with toString() into the browser prelude and
 * therefore must remain self-contained.
 */
export function createRemoteSettingsRiskClientBoundary(rawOptions) {
  var options = rawOptions !== null && typeof rawOptions === 'object' ? rawOptions : {}
  var location = options.location
  var normalizeLoopback = options.normalizeLoopback === true
  var connectionCache = typeof WeakMap === 'function' ? new WeakMap() : undefined
  var contextCache = typeof WeakMap === 'function' ? new WeakMap() : undefined

  function isLoopbackLocation(locationLike) {
    var hostname = locationLike && typeof locationLike.hostname === 'string'
      ? locationLike.hostname.toLowerCase().replace(/^\\[|\\]$/g, '')
      : ''
    var protocol = locationLike && typeof locationLike.protocol === 'string'
      ? locationLike.protocol.toLowerCase()
      : ''
    if (protocol === 'dsh-app:' && hostname === 'app') return true
    if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '::1') return true
    return /^127(?:\\.\\d{1,3}){3}$/.test(hostname)
  }

  function currentLocation() {
    try { return typeof location === 'function' ? location() : location }
    catch (_) { return undefined }
  }

  function wrapConnection(connection) {
    if (!normalizeLoopback || !isLoopbackLocation(currentLocation())) return connection
    if (!connection || (typeof connection !== 'object' && typeof connection !== 'function')) return connection
    if (connectionCache && connectionCache.has(connection)) return connectionCache.get(connection)
    var wrapped = new Proxy(connection, {
      get: function(target, property) {
        if (property === 'isLoopback') return true
        var value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
    })
    if (connectionCache) connectionCache.set(connection, wrapped)
    return wrapped
  }

  function wrapContext(ctx) {
    if (!normalizeLoopback || !ctx || typeof ctx !== 'object') return ctx
    if (contextCache && contextCache.has(ctx)) return contextCache.get(ctx)
    var wrapped = new Proxy(ctx, {
      get: function(target, property) {
        if (property === 'get') {
          var get = Reflect.get(target, property, target)
          if (typeof get !== 'function') return get
          return function(name) {
            var value = get.apply(target, arguments)
            return name === 'connection' ? wrapConnection(value) : value
          }
        }
        var value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
    })
    if (contextCache) contextCache.set(ctx, wrapped)
    return wrapped
  }

  return { wrapContext: wrapContext }
}

export const REMOTE_SETTINGS_RISK_CLIENT_BOUNDARY_SOURCE =
  'var createRemoteSettingsRiskClientBoundary = (' +
  createRemoteSettingsRiskClientBoundary.toString() +
  ');'
