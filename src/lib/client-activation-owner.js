import { createLocalSettingsScope } from './client-local-settings-scope.js'
import { createLocalRemoteSettingsPermissionClientBoundary } from './local-remote-settings-permission.js'
import { createRemoteSettingsRiskClientBoundary } from './remote-settings-risk-client-boundary.js'

// The local route remains owner-authorized on the Host. Remote pages must
// never acquire a local settings scope, even when connection metadata is stale.
export function createNativeClientActivation(ctx, { remote, fetchImpl, confirmImpl, alertImpl, locale, location } = {}) {
  const scope = remote ? undefined : createLocalSettingsScope({
    endpoint: '/_dsh/vision-router/local-settings', fetchImpl,
  })
  const binder = { bind(spec) {
    if (spec?.namespace !== 'vision-router') throw new Error('Unsupported DVR settings namespace')
    return scope
  } }
  const facade = new Proxy(ctx, {
    get(target, property) {
      if (property === 'settingsScope') return binder
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const permission = createLocalRemoteSettingsPermissionClientBoundary({
    endpoint: '/_dsh/vision-router/remote-settings-permission',
    field: 'allowRemoteSettings', fetchImpl,
  })
  const risk = createRemoteSettingsRiskClientBoundary({
    confirmImpl, alertImpl, locale, location, normalizeLoopback: true,
  })
  const wrapped = risk.wrapContext(permission.wrapContext(facade))
  return {
    ctx: wrapped,
    localScope: scope ? wrapped.settingsScope.bind({ namespace: 'vision-router' }) : undefined,
    dispose: () => scope?.dispose(),
  }
}
