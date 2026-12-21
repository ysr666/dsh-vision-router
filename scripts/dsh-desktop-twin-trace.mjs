// Parses only the existing authoritative owner trace and synthetic fixture topology.
// No raw owner/error bodies, auth headers, route URLs or tokens enter the receipt.
const settingsPrefix = 'vision-router: DSH 0.1.7 settings trace '
const topologyPrefix = 'DVR_DESKTOP_TWIN_TOPOLOGY '
const admittedStages = new Set([
  'handler-enter', 'body-read-done', 'mutate-start', 'mutate-done',
  'response', 'response-error', 'generation-mount', 'generation-dispose',
])
const integers = ['generation', 'requestId', 'expectedRevision', 'revision', 'status', 'ops']
const limit = 128
const lineLimit = 32768
const validNumber = value => Number.isSafeInteger(value) && value >= 0

export function createDesktopTwinTrace(clock = Date.now) {
  const rows = []
  const buffers = new Map()
  const posts = new Set()
  let seq = 0
  const push = record => {
    rows.push({ seq: ++seq, observedMs: clock(), ...record })
    if (rows.length > limit) rows.shift()
  }
  function consume(line, forward) {
    const settingsIndex = line.indexOf(settingsPrefix)
    const topologyIndex = line.indexOf(topologyPrefix)
    if (settingsIndex < 0 && topologyIndex < 0) {
      forward(line.replace(/(dsh web:\s*https?:\/\/[^\s?]+\?)\S+/i, '$1[redacted]'))
      return
    }
    // Drop unknown or invalid records in these diagnostic streams, not just fields.
    if (settingsIndex >= 0) {
      const value = line.slice(settingsIndex + settingsPrefix.length)
      const match = /^([a-z-]+)(?: (\{.*\}))?\s*$/u.exec(value)
      if (!match || !admittedStages.has(match[1]) || !match[2]) return
      let fields
      try { fields = JSON.parse(match[2]) } catch { return }
      if (!fields || typeof fields !== 'object') return
      const stage = match[1]
      const { requestId } = fields
      if (stage === 'handler-enter' && fields.method === 'POST' && validNumber(requestId)) {
        posts.add(requestId)
        if (posts.size > limit) posts.delete(posts.values().next().value)
      }
      if (!stage.startsWith('generation-') && !posts.has(requestId)) return
      const facts = Object.fromEntries(integers.filter(key => validNumber(fields[key])).map(key => [key, fields[key]]))
      const conflict = stage === 'response-error' && fields.code === 'SETTINGS_CONFLICT'
      push({ category: 'settings-owner', stage, ...facts, ...(conflict ? { conflict: true } : {}) })
      if (stage === 'response' || stage === 'response-error') posts.delete(requestId)
      return
    }
    let fields
    try { fields = JSON.parse(line.slice(topologyIndex + topologyPrefix.length)) } catch { return }
    if (!fields || !validNumber(fields.seq) || !['topology-change', 'initial-topology'].includes(fields.kind) ||
        !['source', 'twin', 'dvrHttp'].every(key => typeof fields[key] === 'boolean')) return
    push({ category: 'registry', stage: fields.kind, source: fields.source, twin: fields.twin,
      dvrHttp: fields.dvrHttp, fixtureSeq: fields.seq })
  }
  return {
    rows,
    feed(channel, chunk, forward) {
      const state = buffers.get(channel) ?? { current: '', oversized: false }
      buffers.set(channel, state)
      const parts = chunk.split('\n')
      for (let i = 0; i < parts.length; i++) {
        if (!state.oversized && state.current.length + parts[i].length <= lineLimit) state.current += parts[i]
        else { state.oversized = true; state.current = '' }
        if (i < parts.length - 1) {
          if (!state.oversized) consume(state.current.replace(/\r$/u, ''), forward)
          state.current = ''
          state.oversized = false
        }
      }
    },
  }
}
