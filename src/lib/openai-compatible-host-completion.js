function tokenCount(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function hostUsage(usage) {
  const prompt = usage?.prompt_tokens
  const output = usage?.completion_tokens
  if (!tokenCount(prompt) || !tokenCount(output)) return undefined

  // Chat Completions folds cache reads/writes into prompt_tokens. Compatible
  // endpoints also put the same cache-read counter under known alternate keys.
  const reads = [
    usage.prompt_tokens_details?.cached_tokens,
    usage.prompt_cache_hit_tokens,
    usage.cached_tokens,
  ].filter((value) => value != null)
  const read = reads[0]
  if (reads.some((value) => !tokenCount(value) || value !== read)) return undefined
  const write = usage.prompt_tokens_details?.cache_write_tokens
  if (write != null && !tokenCount(write)) return undefined
  const input = prompt - (read ?? 0) - (write ?? 0)
  const total = prompt + output
  if (!tokenCount(input) || !tokenCount(total) ||
      (usage.total_tokens != null && usage.total_tokens !== total) ||
      (usage.prompt_cache_miss_tokens != null && usage.prompt_cache_miss_tokens !== input)) {
    return undefined
  }

  // Reasoning is a subset of output, never an additional charge/count here.
  const reasoning = usage.completion_tokens_details?.reasoning_tokens
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: total,
    ...(read === undefined ? {} : { cacheReadTokens: read }),
    ...(write == null ? {} : { cacheWriteTokens: write }),
    ...(tokenCount(reasoning) && reasoning <= output ? { reasoningTokens: reasoning } : {}),
  }
}

/** Outcome for the Host-facing text/image adapter, not a legacy tool answer. */
export function openAICompatibleHostCompletion(response) {
  const choice = Array.isArray(response?.choices) ? response.choices[0] : undefined
  const message = choice?.message
  const content = message?.content
  const text = typeof content === 'string' ? content.trim() : ''
  const finish = choice?.finish_reason
  const usage = hostUsage(response?.usage)
  const failure = (code, message) => ({ text: '', usage, reason: { kind: 'error', failure: { code, message } } })

  if (finish === 'content_filter' || (typeof message?.refusal === 'string' && message.refusal !== '')) {
    return failure('CONTENT_REFUSED', 'vision-http: provider refused this response')
  }
  if (finish === 'tool_calls' || finish === 'function_call' ||
      (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) ||
      message?.function_call != null) {
    return failure('UNSUPPORTED_CONTENT', 'vision-http: provider returned tool calls on a text/image-only route')
  }
  // Preserve visible partial text. If only hidden work exhausted the budget,
  // report truncation without pretending there is a visible answer.
  if (finish === 'length' && (content == null || typeof content === 'string')) {
    return { text, usage, reason: { kind: 'max-tokens' } }
  }
  if (typeof content !== 'string' || (finish != null && finish !== 'stop' && finish !== 'end')) {
    return failure('MALFORMED_RESPONSE', 'vision-http: provider returned an unsupported completion')
  }
  if (finish != null && text === '') {
    return failure('EMPTY_RESPONSE', 'vision-http: provider stopped without returning visible content')
  }
  // A number of compatible non-streaming backends omit the terminal field.
  // Retain their existing plain-text compatibility; never infer truncation
  // from reported token counts alone.
  return { text, usage, reason: { kind: 'stop' } }
}
