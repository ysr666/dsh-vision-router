// Native endpoint fixtures, not the OpenAI-compatible completion shape.
// https://lmstudio.ai/docs/developer/rest/chat
const result = (output, count = 4) => ({
  model_instance_id: 'local-fixture', output,
  stats: { input_tokens: 31, total_output_tokens: count, reasoning_output_tokens: 1 },
})
const text = (content) => ({ type: 'message', content })
const reasoning = { type: 'reasoning', content: 'fixture reasoning must not be emitted' }
const stop = (text) => ({ kind: 'stop', text })
const error = (code) => ({ kind: 'error', code })

export const lmStudioNativeOutcomeCases = [
  {
    name: 'text and reasoning at configured cap',
    body: JSON.stringify(result([reasoning, text('visible one'), text('visible two')], 17)),
    expected: stop('visible one\nvisible two'),
  },
  { name: 'empty output', body: JSON.stringify(result([])), expected: error('EMPTY_RESPONSE') },
  { name: 'reasoning only at cap', body: JSON.stringify(result([reasoning], 17)), expected: error('EMPTY_RESPONSE') },
  { name: 'blank visible text', body: JSON.stringify(result([text(' \n ')])), expected: error('EMPTY_RESPONSE') },
  { name: 'non-array output', body: JSON.stringify({ output: 'not an array' }), expected: error('MALFORMED_RESPONSE') },
  { name: 'invalid text item', body: JSON.stringify(result([text([])])), expected: error('MALFORMED_RESPONSE') },
  { name: 'invalid JSON body', body: '{bad JSON', expected: error('MALFORMED_RESPONSE') },
  {
    name: 'tool output cannot be projected as text',
    body: JSON.stringify(result([text('uncommitted'), { type: 'tool_call', tool: 'fixture', arguments: {}, output: 'three' }])),
    expected: error('UNSUPPORTED_CONTENT'),
  },
  {
    name: 'invalid tool result is not a successful chat',
    body: JSON.stringify(result([{ type: 'invalid_tool_call', reason: 'invalid_name', metadata: { type: 'invalid_name', tool_name: 'fixture' } }])),
    expected: error('UNSUPPORTED_CONTENT'),
  },
  {
    name: 'unknown typed item cannot be silently dropped',
    body: JSON.stringify(result([text('uncommitted'), { type: 'future_content' }])),
    expected: error('UNSUPPORTED_CONTENT'),
  },
]
