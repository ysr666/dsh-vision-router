/**
 * The native non-streaming chat response documents visible and reasoning blocks,
 * tool records, and aggregate stats, but no reason for completion or cache
 * split. Project the text-only Host outcome without inferring either from
 * token counts. Private vision helpers retain their existing string contract.
 * https://lmstudio.ai/docs/developer/rest/chat
 */
export function lmStudioNativeHostCompletion(response) {
  const failure = (code, message) => ({ text: '', reason: { kind: 'error', failure: { code, message } } })
  const malformed = () => failure('MALFORMED_RESPONSE', 'vision-http: LM Studio native chat returned malformed output')
  if (!Array.isArray(response?.output)) return malformed()
  const parts = []
  for (const item of response.output) {
    const type = item?.type
    if (typeof type !== 'string' || type === '') return malformed()
    if (type !== 'message' && type !== 'reasoning') {
      return failure('UNSUPPORTED_CONTENT', 'vision-http: LM Studio native chat returned unsupported output')
    }
    if (typeof item.content !== 'string') return malformed()
    if (type === 'message') parts.push(item.content)
  }
  const text = parts.join('\n').trim()
  if (text === '') return failure('EMPTY_RESPONSE', 'vision-http: LM Studio native chat returned no visible answer')
  return { text, reason: { kind: 'stop' } }
}
