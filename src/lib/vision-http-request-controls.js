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

/**
 * The native LM Studio chat request is a system prompt followed by
 * user text/image parts; it cannot represent an explicit assistant/tool turn.
 * Adjacent user records are allowed and their content order is preserved.
 * Do not change the private vision helper, opt into server-side persistence,
 * or silently switch protocols to make an unsupported Host history fit.
 * https://lmstudio.ai/docs/developer/rest (inference endpoint comparison)
 */
export function visionHttpNativeHistoryFailure(format, messages) {
  if (format !== 'lmstudio') return undefined
  let userSeen = false
  for (const message of messages ?? []) {
    if (message?.role === 'user') {
      userSeen = true
    } else if (message?.role !== 'system' || userSeen) {
      return {
        code: 'UNSUPPORTED_CONTENT',
        message: 'vision-http: LM Studio native chat accepts only leading system prompts and user input, not role-bearing history',
      }
    }
  }
  return undefined
}

/** A selected text/image adapter must not serialize an incomplete tool turn. */
export function visionHttpHistoryFailure(format, messages, direct) {
  const nativeFailure = visionHttpNativeHistoryFailure(format, messages)
  if (nativeFailure !== undefined || !direct) return nativeFailure
  for (const message of messages ?? []) {
    if (message?.role === 'tool' || (Array.isArray(message?.content) && message.content.some((block) =>
      block?.type === 'tool-result' || (message.role === 'assistant' && block?.type === 'tool-call')
    ))) {
      return {
        code: 'UNSUPPORTED_CONTENT',
        message: 'vision-http: this route cannot carry tool calls or results. Select a tool-capable model to continue.',
      }
    }
  }
  return undefined
}

export const correctedMaxTokensDiagnostic = 'corrected route: maxTokens must be a positive safe integer'
export const correctedWholeTurnMaxTokens = (value) => {
  if (value === undefined) return 65536
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}
export const correctedHostToolInput = ({ tools, toolHistory }) =>
  Boolean(tools?.length || toolHistory?.tools?.length || toolHistory?.updates?.length)
export const invalidCorrectedVisionFinish = (message) => ({
  type: 'finish',
  reason: { kind: 'error', failure: { code: 'INVALID_REQUEST', message } },
})
export const correctedToolHistorySkip = (pair) =>
  `${pair.provider}/${pair.model}: corrected route cannot carry Host tool calls or results; select a tool-capable model`
