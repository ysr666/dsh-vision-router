function tokenCount(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function hostUsage(usage) {
  const {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    cache_read_input_tokens: read,
    cache_creation_input_tokens: write,
  } = usage ?? {}
  if (!tokenCount(inputTokens) || !tokenCount(outputTokens) ||
      (read != null && !tokenCount(read)) ||
      (write != null && !tokenCount(write))) return undefined

  // Messages counts are already disjoint. Null/omitted cache fields aren't
  // observed zeros; omit the exact total when the breakdown is incomplete.
  const complete = read != null && write != null
  const totalTokens = complete ? inputTokens + outputTokens + read + write : undefined
  if (complete && !tokenCount(totalTokens)) return undefined
  const thinking = usage.output_tokens_details?.thinking_tokens
  return {
    inputTokens,
    outputTokens,
    ...(read == null ? {} : { cacheReadTokens: read }),
    ...(write == null ? {} : { cacheWriteTokens: write }),
    ...(totalTokens === undefined ? {} : { totalTokens }),
    ...(tokenCount(thinking) && thinking <= outputTokens ? { reasoningTokens: thinking } : {}),
  }
}

/** Project a non-streaming Messages response at the Host text/image boundary. */
export function anthropicCompatibleHostCompletion(response, text) {
  const finish = response?.stop_reason
  const usage = hostUsage(response?.usage)
  const failure = (code, message) => ({ text: '', usage, reason: { kind: 'error', failure: { code, message } } })

  if (finish === 'refusal') {
    return failure('CONTENT_REFUSED', 'vision-http: provider refused this response')
  }
  const blocks = response?.content
  if (finish === 'tool_use' || finish === 'pause_turn' ||
      (Array.isArray(blocks) && blocks.some((block) => typeof block?.type === 'string' &&
        !['text', 'thinking', 'redacted_thinking'].includes(block.type)))) {
    return failure('UNSUPPORTED_CONTENT', 'vision-http: Messages response requires unsupported content or continuation')
  }
  if (!Array.isArray(blocks) || blocks.some((block) =>
    typeof block?.type !== 'string' || (block.type === 'text' && typeof block.text !== 'string'))) {
    return failure('MALFORMED_RESPONSE', 'vision-http: provider returned malformed Messages content')
  }
  if (finish === 'max_tokens') return { text, usage, reason: { kind: 'max-tokens' } }
  if (finish != null && finish !== 'end_turn' && finish !== 'stop_sequence') {
    return failure('UNSUPPORTED_CONTENT', 'vision-http: provider returned an unsupported Messages stop reason')
  }
  if (text === '') {
    return failure('EMPTY_RESPONSE', 'vision-http: provider stopped without returning visible content')
  }
  // Older compatible servers may omit stop_reason on plain text responses.
  return { text, usage, reason: { kind: 'stop' } }
}
