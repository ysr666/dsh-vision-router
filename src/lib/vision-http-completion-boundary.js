// A parsed text/image response can be unusable without making its route
// unhealthy. Do not infer ownership from a provider name, failure code or
// diagnostic text: a transport or unrelated adapter can report the same code.
const unsupportedResponses = new WeakSet()
// Only the local dispatcher supplies this provider. Keep the proof off the
// public frame so a copied/foreign stop cannot schedule a residency request.
const localOllamaStops = new WeakMap()

export function visionHttpCompletionFinish(completion, localProvider) {
  const reason = completion?.reason ?? { kind: 'stop' }
  if (reason.kind === 'error' && reason.failure?.code === 'UNSUPPORTED_CONTENT') {
    unsupportedResponses.add(reason.failure)
  }
  const finish = { type: 'finish', reason }
  const format = localProvider?.format ?? 'openai'
  if (localProvider?.name === 'local-ollama' && (format === 'openai' || format === 'anthropic') &&
      reason.kind === 'stop' && typeof completion?.text === 'string' && completion.text !== '') {
    localOllamaStops.set(finish, { provider: localProvider })
  }
  return finish
}

// Between dispatch and acceptance, the owning plugin generation binds the
// background action. Neither a provider id nor receiving a staged stop is
// sufficient to renew. A stop accepted more than once remains one-shot.
export function bindOllamaResidencyRenewal(finish, renew) {
  const stop = localOllamaStops.get(finish)
  if (stop === undefined) return false
  stop.renew = renew
  return true
}

export function renewOllamaResidency(finish, model) {
  const stop = localOllamaStops.get(finish)
  if (stop?.renew === undefined || model !== (stop.provider.name + '/' + stop.provider.model)) return
  localOllamaStops.delete(finish)
  if (finish.type !== 'finish' || finish.reason?.kind !== 'stop') return
  try { stop.renew(stop.provider) } catch { /* never fail a completed response */ }
}

export function isVisionHttpUnsupportedResponse(failure) {
  // The Host forwards in-band failures by reference. If a boundary copies the
  // payload, do not infer that the copy came from our response parser.
  return unsupportedResponses.has(failure) && failure.code === 'UNSUPPORTED_CONTENT'
}
