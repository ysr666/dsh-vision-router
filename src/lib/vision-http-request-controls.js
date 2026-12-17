// Host whole-turn request controls for the vision-http route. The private
// vision subcalls still own their distinct prompts and budgets.

export function visionHttpSystemMessage(system) {
  if (typeof system !== 'string' || system === '') return undefined
  return { role: 'system', content: [{ type: 'text', text: system }] }
}

export function resolveVisionHttpMaxTokens(providerMaxTokens, requestedMaxTokens) {
  const providerLimit = providerMaxTokens ?? 4096
  const valid = (value) => Number.isSafeInteger(value) && value > 0
  if (!valid(providerLimit)) return undefined
  if (requestedMaxTokens === undefined) return providerLimit
  if (!valid(requestedMaxTokens)) return undefined
  return Math.min(providerLimit, requestedMaxTokens)
}

export function resolveVisionHttpSampling(format, { temperature, stop }, route = 'vision-http') {
  const invalid = (message) => ({ failure: { code: 'INVALID_REQUEST', message: route + ': ' + message } })
  if (temperature !== undefined && !Number.isFinite(temperature)) {
    return invalid('temperature must be a finite number')
  }
  let stopSequences
  if (stop !== undefined) {
    if (!Array.isArray(stop)) return invalid('stop must be a list of strings')
    stopSequences = []
    for (const sequence of stop) {
      if (typeof sequence !== 'string') return invalid('stop must be a list of strings')
      stopSequences.push(sequence)
    }
    // The native LM Studio chat schema has temperature but no stop field.
    // Do not silently ignore a stop request or switch the configured protocol.
    if (format === 'lmstudio' && stopSequences.length > 0) {
      return { failure: {
        code: 'UNSUPPORTED_OPTION',
        message: 'vision-http: LM Studio native chat has no stop-sequences option',
      } }
    }
  }
  return { controls: {
    ...(temperature === undefined ? {} : { temperature }),
    ...(stopSequences?.length > 0 ? { stop: stopSequences } : {}),
  } }
}
