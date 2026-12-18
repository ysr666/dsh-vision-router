export function throwIfVisionTaskAborted(signal, error) {
  if (!signal?.aborted) return
  if (signal.reason instanceof Error) throw signal.reason
  if (error instanceof Error) throw error
  const aborted = new Error('vision task aborted')
  aborted.name = 'AbortError'
  aborted.code = 'ABORT_ERR'
  throw aborted
}

// A provider may ignore AbortSignal and leave iterator.next() pending forever.
// For whole-turn routing this adapter is the Agent stream itself (unlike
// vision_describe, it is not protected by the tool execution timeout wrapper).
// Race each next() with the task signal, and do not await a noncooperative
// iterator's return() while unwinding: the user's turn must always settle.
export async function* streamVisionWithAbort(source, signal) {
  const iterator = source?.[Symbol.asyncIterator]?.()
  if (!iterator) throw new TypeError('vision chain expected an asynchronous stream')
  let completed = false
  try {
    for (;;) {
      throwIfVisionTaskAborted(signal)
      let onAbort
      const aborted = signal
        ? new Promise((_, reject) => {
            onAbort = () => reject(
              signal.reason instanceof Error
                ? signal.reason
                : Object.assign(new Error('vision stream aborted'), { name: 'AbortError', code: 'ABORT_ERR' }),
            )
            signal.addEventListener('abort', onAbort, { once: true })
            if (signal.aborted) onAbort()
          })
        : undefined
      let step
      try {
        // A late rejection remains observed by Promise.race even if cancellation
        // wins, avoiding unhandled rejection in a provider that later wakes.
        const next = Promise.resolve().then(() => iterator.next())
        step = await (aborted ? Promise.race([next, aborted]) : next)
      } finally {
        if (onAbort) signal.removeEventListener('abort', onAbort)
      }
      if (step.done) {
        completed = true
        return
      }
      yield step.value
    }
  } finally {
    if (!completed && typeof iterator.return === 'function') {
      try {
        // The underlying adapter might never settle. Attempt cleanup, but
        // never block the Agent waiting for a broken third-party stream.
        void Promise.resolve(iterator.return()).catch(() => {})
      } catch { /* noncooperative iterator; outer turn is already settling */ }
    }
  }
}

// Ordinary text is the bounded unheld case. Auxiliary calls, tool semantics,
// opaque replay and every kind of image/file history keep their old policy.
export function isPlainTextChainRequest(options) {
  const empty = value => Array.isArray(value) && value.length === 0
  const history = options.toolHistory
  return options.purpose === undefined && (options.tools === undefined || empty(options.tools)) &&
    (history === undefined || (empty(history?.tools) && empty(history?.updates))) &&
    Array.isArray(options.messages) && options.messages.length > 0 && options.messages.every(message =>
      ['system', 'user', 'assistant'].includes(message?.role) &&
      message.source?.replayState === undefined &&
      Array.isArray(message.content) && message.content.every(block => block?.type === 'text'))
}

export function trackChainTextPublication() {
  let plain = true
  let visible = false
  const isVisible = text => typeof text === 'string' && text.trim() !== ''
  const isTextBlock = type => type === 'text' || type === 'reasoning'
  return {
    observe(chunk) {
      switch (chunk?.type) {
        case 'text-delta':
          visible ||= isVisible(chunk.text)
          break
        case 'block-start':
          plain &&= isTextBlock(chunk.blockType)
          break
        case 'block-end':
          plain &&= isTextBlock(chunk.block?.type)
          visible ||= chunk.block?.type === 'text' && isVisible(chunk.block.text)
          break
        case 'reasoning-delta':
        case 'usage':
          break
        default:
          // A tool or unknown content frame is not this text-only case.
          plain = false
      }
    },
    finishFailure(kind, code, message) {
      if (!plain || !visible) return undefined
      if (kind === 'aborted' && code === undefined) {
        return { type: 'finish', reason: { kind } }
      }
      // Continue to publish only the same normalized code/message surface.
      // Do not carry replay or extra provider metadata into the outer route.
      return { type: 'finish', reason: {
        kind, failure: { code: typeof code === 'string' ? code : 'UNKNOWN', message },
      } }
    },
  }
}
