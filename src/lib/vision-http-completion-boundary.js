// A parsed text/image response can be unusable without making its route
// unhealthy. Do not infer ownership from a provider name, failure code or
// diagnostic text: a transport or unrelated adapter can report the same code.
const unsupportedResponses = new WeakSet()

export function visionHttpCompletionFinish(completion) {
  const reason = completion?.reason ?? { kind: 'stop' }
  if (reason.kind === 'error' && reason.failure?.code === 'UNSUPPORTED_CONTENT') {
    unsupportedResponses.add(reason.failure)
  }
  return { type: 'finish', reason }
}

export function isVisionHttpUnsupportedResponse(failure) {
  // The Host forwards in-band failures by reference. If a boundary copies the
  // payload, do not infer that the copy came from our response parser.
  return unsupportedResponses.has(failure) && failure.code === 'UNSUPPORTED_CONTENT'
}
