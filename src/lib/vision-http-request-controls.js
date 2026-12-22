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

export class InvalidCorrectedVisionRequest extends Error {}

export function resolveCorrectedVisionRequestControls(messages, options) {
  // Corrected direct transport currently produces text, not a Host tool
  // stream. Decline this candidate before credentials or image bytes are
  // read; the Chain can still try a Host adapter with the original tools.
  if (correctedHostToolInput(options) ||
      (options.wholeTurnControls != null && visionHttpHistoryFailure('anthropic', messages, true))) {
    throw Object.assign(new Error('corrected route cannot carry Host tool declarations or history'), {
      code: 'UNSUPPORTED_OPTION',
    })
  }
  // Validate only the Chain's explicit whole-turn projection before
  // resolving the transport credential or reading pixels. Auxiliary callers
  // remain on their existing request shape.
  const wholeTurn = options.wholeTurnControls != null
  const turnControls = options.wholeTurnControls ?? {}
  const maxTokens = wholeTurn
    ? correctedWholeTurnMaxTokens(turnControls.maxTokens)
    : options.maxTokens ?? 4096
  if (maxTokens === undefined) throw new InvalidCorrectedVisionRequest(correctedMaxTokensDiagnostic)
  const { system: oneShotSystem } = turnControls
  if (oneShotSystem !== undefined && typeof oneShotSystem !== 'string') {
    throw new InvalidCorrectedVisionRequest('corrected route: system must be a string')
  }
  const sampling = resolveVisionHttpSampling('anthropic', turnControls, 'corrected route')
  if (sampling.failure !== undefined) throw new InvalidCorrectedVisionRequest(sampling.failure.message)
  return { wholeTurn, oneShotSystem, maxTokens, sampling }
}

export class ChainImageMismatch extends Error {
  code = 'UNSUPPORTED_CONTENT'
  constructor(message = 'native Chain candidate cannot consume the current retained image') { super(message) }
}

export async function* streamNativeChainCall(llm, cap, options, checkImage = false, originalMessages = options.messages, requiresInHistory = false) {
  const input = originalMessages ?? []
  const lastUser = checkImage ? input.findLastIndex(message => message?.role === 'user') : -1
  const retainedImage = message => Array.isArray(message?.content) &&
    message.content.some(block => block?.type === 'image' && block.offloaded !== true && block.attachment)
  const latest = input[lastUser]
  const userImage = retainedImage(latest)
  const callOwners = new Map()
  const activeToolImages = []
  for (let i = lastUser + 1; lastUser >= 0 && i < input.length; i++) {
    const message = input[i]
    if (message?.role === 'assistant' && Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block?.type === 'tool-call' && typeof block.id === 'string' && block.id !== '') {
          callOwners.set(block.id, message)
        }
      }
    } else if (message?.role === 'tool' && retainedImage(message)) {
      const owner = callOwners.get(message.toolCallId)
      if (owner !== undefined) activeToolImages.push([owner, message])
    }
  }
  if (userImage && options.messages?.findLast(message => message?.role === 'user') !== latest) {
    throw new ChainImageMismatch('native Chain context budget removed the current retained image')
  }
  if (activeToolImages.some(([call, result]) =>
    !options.messages?.includes(call) || !options.messages?.includes(result))) {
    throw new ChainImageMismatch('native Chain context budget removed a current retained tool result image')
  }
  const active = userImage || activeToolImages.length > 0
  if (cap === undefined && !active && !requiresInHistory && options.stop === undefined) {
    yield* llm.stream(options)
    return
  }
  if (cap === 0 && !active && !requiresInHistory && options.stop === undefined) {
    const { maxTokens: _defaultCap, ...nativeOptions } = options
    yield* llm.stream(nativeOptions)
    return
  }
  if (cap !== undefined && (!Number.isSafeInteger(cap) || cap < 0)) {
    throw Object.assign(new Error('native Chain maxTokens must be a positive safe integer or the zero default sentinel'), {
      code: 'UNSUPPORTED_OPTION',
    })
  }
  if ((options.temperature !== undefined && !Number.isFinite(options.temperature)) ||
    (options.stop !== undefined && (!Array.isArray(options.stop) || options.stop.some(part => typeof part !== 'string')))) {
    throw Object.assign(new Error('invalid native Chain sampling controls'), { code: 'UNSUPPORTED_OPTION' })
  }
  const explicitCap = cap !== undefined && cap !== 0
  const prepared = await llm.prepareCall({
    provider: options.provider, model: options.model,
    ...(explicitCap ? { maxTokens: cap } : {}),
    ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
    ...(options.stop === undefined ? {} : { stop: options.stop }),
  }, options.signal)
  if (requiresInHistory && prepared.toolUpdate !== 'in-history') {
    throw Object.assign(new Error(chainToolUpdateDiagnostic(options)), { code: 'UNSUPPORTED_CONTENT' })
  }
  if (active && Array.isArray(prepared.inputModalities) && !prepared.inputModalities.includes('image')) {
    throw new ChainImageMismatch()
  }
  if (explicitCap && prepared.config.maxTokens !== cap) {
    throw new Error('native Chain candidate did not preserve the requested maxTokens')
  }
  if (prepared.config.temperature !== options.temperature ||
    (options.stop === undefined ? prepared.config.stop !== undefined :
      !Array.isArray(prepared.config.stop) || options.stop.length !== prepared.config.stop.length ||
      options.stop.some((part, i) => part !== prepared.config.stop[i]))) {
    throw Object.assign(new Error('native Chain candidate did not preserve requested sampling controls'), { code: 'UNSUPPORTED_OPTION' })
  }
  const { maxTokens: _sourceCap, ...nativeOptions } = options
  yield* prepared.stream({ ...nativeOptions, ...prepared.config })
}

export function requiresChainToolUpdate(options) {
  const ids = new Set((options.toolHistory?.updates ?? []).map(update => update.messageId))
  return (options.messages ?? []).some(message => message.role === 'developer' && ids.has(message.id))
}

export function dropsChainToolUpdate(options, kept) {
  if (kept === options.messages) return false
  const ids = new Set((options.toolHistory?.updates ?? []).map(update => update.messageId))
  return (options.messages ?? []).some(message =>
    message.role === 'developer' && ids.has(message.id) && !kept.includes(message))
}

export const chainToolUpdateDiagnostic = pair =>
  `${pair.provider}/${pair.model}: candidate cannot preserve the active Host tool update in history`

export function recentChainImageIds(input, collectImageBlocks, isOffloadedImageBlock) {
  const messages = input ?? []
  // Nested tool-result images are relevant to this turn's later text followups.
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (!message || message.role !== 'user' || !Array.isArray(message.content)) continue
    const ids = collectImageBlocks([message]).filter(({ block }) => !isOffloadedImageBlock(block)).map(({ id }) => id)
    if (ids.length > 0) return ids
  }
  return []

}
