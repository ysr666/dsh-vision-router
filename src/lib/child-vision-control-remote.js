import { createChildVisionControl } from './child-vision-control.js'
import { createNativeVisionControlContribution } from './native-vision-control-client.js'
import { nativeVisionControlSessionIdSchema, nativeVisionControlViewSchema, nativeVisionMutationRequestSchema, nativeVisionMutationReceiptSchema } from './native-vision-control-wire.js'

/** Optional alpha.3 child control carrier. Separate namespace prevents an old
 * Agent lookup from becoming a raw-ID authority. The custom lookup declares
 * the exact child Session as its Gateway resource, before the receiver runs.
 */
export function installChildVisionControlRemote(ctx, store, options) {
  if (typeof ctx?.inject !== 'function') return
  return ctx.inject(['typert', 'agents', 'llm', 'subagents', 'sessionQuery'], scope => {
    const registry = scope.typert
    if (typeof registry?.lookups?.register !== 'function' ||
        typeof registry.register !== 'function' ||
        typeof scope.subagents?.selectModelByUser !== 'function' ||
        typeof scope.sessionQuery?.observeSession !== 'function') return
    const contribution = createNativeVisionControlContribution({
      id: nativeVisionControlSessionIdSchema, view: nativeVisionControlViewSchema,
      request: nativeVisionMutationRequestSchema, receipt: nativeVisionMutationReceiptSchema,
    }, true)
    const namespace = 'dvrChildVision'
    const lifetime = new AbortController()
    const control = createChildVisionControl(scope, store, options)
    const combined = signal => signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal
    const receiver = {
      async set(child, request, signal) {
        const current = combined(signal)
        current.throwIfAborted()
        return nativeVisionMutationReceiptSchema.parse(await control.set(child.id,
          nativeVisionMutationRequestSchema.parse(request), current))
      },
      observe(child, signal) {
        const current = combined(signal)
        return (async function* () {
          for await (const value of control.observe(child.id, current)) {
            yield nativeVisionControlViewSchema.parse(value)
          }
        })()
      },
    }
    Object.defineProperty(receiver, 'typertRemote', {
      value: Object.freeze({ service: receiver, serviceKey: namespace, namespace }), enumerable: true,
    })
    let releaseLookup, releaseReceiver, releaseDefinition
    const dispose = () => {
      lifetime.abort()
      for (const release of [releaseDefinition, releaseReceiver, releaseLookup]) {
        try { void Promise.resolve(release?.()).catch(() => {}) } catch {}
      }
      releaseDefinition = releaseReceiver = releaseLookup = undefined
    }
    scope.effect(() => dispose, 'vision-router: child strict Remote lifetime')
    try {
      releaseLookup = registry.lookups.register('dvrVisionChild', {
        parameter: 'child', wire: 'childId', resource: 'session',
        hostTypeSymbol: 'dsh-vision-router-native-control#ChildSessionTarget',
        wireTypeSymbol: '@deepseek-ai/dsh-session/types#SessionId',
        resolve: id => typeof id === 'string' && id.length > 0 ? Object.freeze({ id }) : undefined,
      })
      const lookup = registry.lookups.get('dvrVisionChild')
      if (lookup?.resource !== 'session' || lookup.wire !== 'childId') throw Error('child lookup resource not registered')
      releaseReceiver = scope.provide(namespace, receiver)
      releaseDefinition = registry.register({
        package: contribution.package, face: 'host', schemas: [],
        model: { services: [], events: [], objects: [] }, invocations: contribution.descriptors,
      })
    } catch (error) {
      dispose()
      scope.logger?.warn?.('vision-router: child Vision control unavailable: %s', String(error))
    }
  })
}
