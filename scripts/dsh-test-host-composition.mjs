import assert from 'node:assert/strict'

// Test-only compatibility across the reviewed Host generations. Keep actual
// Host services and root registration: never emulate a missing Host contract.
export async function sessionComposition(load, sessionModule) {
  const legacy = typeof sessionModule.default === 'function' || typeof sessionModule.apply === 'function'
  const Store = legacy ? sessionModule.default ?? sessionModule
    : (await load('@deepseek-ai/dsh-session-store', 'packages/core/session-store/src/index.ts')).default
  const Data = legacy ? undefined
    : (await load('@deepseek-ai/dsh-session-data-persisted', 'packages/session/session-data-persisted/src/index.ts')).default
  return { Store, Data }
}
export async function mountSessionComposition(ctx, composition) {
  await ctx.plugin(composition.Store)
  if (composition.Data) {
    await ctx.plugin(composition.Data)
    assert.ok(ctx.get('sessionData'), 'exact Host must activate its SessionData service')
  }
  assert.ok(ctx.get('sessions'), 'exact Host must activate its Session store')
}
export function hasNativeRoot(runtime) {
  return typeof runtime.prototype?.setRoot === 'function'
}
export async function nativeToolComposition(load, runtime) {
  return hasNativeRoot(runtime)
    ? load('@deepseek-ai/dsh-tool-registry-native', 'packages/core/tool-registry-native/src/index.ts')
    : load('@deepseek-ai/dsh-tool-executor-native', 'packages/core/tool-executor-native/src/index.ts')
}
