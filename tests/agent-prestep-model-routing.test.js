import assert from 'node:assert/strict'
import test from 'node:test'
import { installPreStepModelRouting, explicitWholeTurnRoutingEnabled } from '../lib/agent-prestep-model-routing.js'
import { blocksHaveRetainedImage } from '../lib/image-offload-compat.js'

const source = (kind = 'user') => ({ kind })
let sequence = 0
const text = (id = String(++sequence)) => ({
  id, role: 'user', source: source(), content: [{ type: 'text', text: 'Question' }],
})
const image = (id = String(++sequence), offloaded = false) => ({
  id, role: 'user', source: source(), content: [{ type: 'image', attachment: { attachmentId: 'mock' }, ...(offloaded ? {offloaded:true}: {}) }],
})
const special = (id = String(++sequence)) => ({
  id, role: 'user', source: source('plugin:dsh-vision-router'), content: [{ type: 'text', text: 'Tool result' }],
})

function harness(config = {}) {
  const handlers = new Map()
  const inboxes = new WeakMap()
  const registered = new Set(config.adapters ?? ['deepseek-official', 'vision-chain', 'deepseek-vision', 'vision-http'])
  const log = { select: [], warnings: [], deepToolActivations: 0 }
  let routing = config.routing ?? true
  let reverse = config.reverse ?? true
  let tool = config.tool ?? true
  const ctx = {
    get(name) {
      if (config.noProjection || name !== 'sessionProjections') return undefined
      return { stateOf(session, key) { return key === 'inbox' ? inboxes.get(session) : undefined } }
    },
    on(name, callback) {
      const array = handlers.get(name) ?? []
      array.push(callback)
      handlers.set(name, array)
    },
    logger: { warn(...args) { log.warnings.push(args) }, debug() {} },
  }
  const options = {
    routingEnabled: () => routing,
    reverseRoutingEnabled: () => reverse,
    routingPairs: () => { if (config.throwPairs) throw new Error('synthetic route config fault'); return [{ provider: 'vision-http', model: 'visual-model' }] },
    chainRoute: () => 'vision-chain',
    wrapperRoute: () => 'deepseek-vision',
    wrapperRegistered: () => true,
    textProvider: () => ({ provider: 'deepseek-official', model: 'deepseek-v4-pro' }),
    hasAdapter: (provider) => registered.has(provider),
    hasImage: blocksHaveRetainedImage,
    toolEnabled: () => tool,
    autoActivateOnImageEnabled: () => config.autoActivate ?? true,
    structuredBootstrapEnabled: () => config.structured ?? false,
    earlyDeepToolsAllowed: config.earlyAllowed,
    activateDeepTools: () => { log.deepToolActivations++; if (config.throwActivation) throw new Error(config.activationError || 'synthetic tool mount fault') },
  }
  const coordinator = installPreStepModelRouting(ctx, options)
  const emit = (event, ...args) => {
    for (const cb of handlers.get(event) ?? []) cb(...args)
  }
  let activeAppend = false
  function agent(initial = {provider:'deepseek-official',model:'deepseek-v4-pro',reasoningEffort:'high'}) {
    const session = {}
    const selected = {...initial}
    const record = {value: selected, committed: undefined}
    const result = {
      session, status: 'idle',
      model: {
        current() { return {...record.value} },
        select(next) {
          assert.equal(activeAppend, false, 'model.select must never reenter a Session append')
          // Match real RC1 AgentModel.select: an already recorded identical
          // provider/model is a no-op, not a new accepted user intent.
          if (record.committed?.provider === next.provider && record.committed?.model === next.model) return
          log.select.push(next)
          record.value = {...next}
          record.committed = {...next}
          emit('session/event', session, {type:'model/selection',data:next})
        },
      },
    }
    const queues = { 'next-turn': [], 'next-step': [] }
    inboxes.set(session, config.nestedInbox
      ? { queues, claim: { pending: [], interrupted: [] } }
      : queues)
    return result
  }
  const queueOf = agent => {
    const state = inboxes.get(agent.session)
    return config.nestedInbox ? state.queues : state
  }
  function insert(agent, message, lane='next-turn') {
    activeAppend=true
    const pending = queueOf(agent)
    pending[lane].push(message)
    activeAppend=false
    emit('agent/inbox/inserted', {agent, message})
  }
  function run(agent) {
    agent.status='running'
    emit('agent/status',{agent,status:'running'})
  }
  function done(agent) {
    emit('agent/turn-stopping', {agent})
  }
  function claim(agent,lane='next-turn') {
    const messages = queueOf(agent)[lane]
    const copy=[...messages]
    messages.length=0
    return {model:agent.model.current(),messages:copy}
  }
  return {agent,insert,run,done,claim,emit,log,coordinator,
    configure(next){if('routing' in next)routing=next.routing;if('reverse' in next)reverse=next.reverse;if('tool' in next)tool=next.tool},
    removeAdapter:provider=>registered.delete(provider),
    setClaims(agent, claim) { inboxes.get(agent.session).claim = claim },
    replaceInbox(agent, state) { inboxes.set(agent.session, state) }}
}

test('modern RC1 image selection commits BEFORE pre-step and tool prompt admission', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  const step=t.claim(agent)
  assert.deepEqual(step.model,{provider:'vision-chain',model:'vision-http/visual-model'})
  assert.equal(t.log.deepToolActivations>=1,true)
  assert.deepEqual(t.log.select,[{provider:'vision-chain',model:'vision-http/visual-model'}])
  assert.deepEqual(t.coordinator.nativeModel(agent),agent.model)
})

test('RC1 restores original text selection, including its reasoning effort, on next turn', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  t.insert(agent,text())
  t.done(agent)
  const next=t.claim(agent)
  assert.deepEqual(next.model,{provider:'deepseek-official',model:'deepseek-v4-pro',reasoningEffort:'high'})
  assert.equal(t.log.select.length,2)
})

test('mixed queued image plus text is routed as an image regardless of append order', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.insert(agent,text())
  t.run(agent)
  assert.equal(t.claim(agent).model.provider,'vision-chain')
})

test('queued next-turn text never overrides a live step with pending next-step image', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  t.insert(agent,image(),'next-step')
  t.insert(agent,text(),'next-turn')
  assert.equal(agent.model.current().provider,'vision-chain')
  assert.equal(t.claim(agent,'next-step').model.provider,'vision-chain')
  t.done(agent)
  assert.equal(t.claim(agent).model.provider,'deepseek-official')
})

test('user steer and internal tool context do not undo an active vision turn', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  t.insert(agent,special(),'next-step')
  t.insert(agent,text(),'next-step')
  assert.equal(t.claim(agent,'next-step').model.provider,'vision-chain')
})

test('text-only user turns retain external manually selected model', () => {
  const t=harness()
  const agent=t.agent({provider:'custom-text',model:'custom-model'})
  t.insert(agent,text())
  t.run(agent)
  assert.equal(t.claim(agent).model.provider,'custom-text')
  assert.equal(t.log.select.length,0)
})

test('manual model changes are never overridden by stale DVR restoration state', () => {
  const t=harness({adapters:['vision-chain','deepseek-official','third-party','deepseek-vision','vision-http']})
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  agent.model.select({provider:'third-party',model:'chosen'})
  t.insert(agent,text())
  t.done(agent)
  assert.deepEqual(t.claim(agent).model,{provider:'third-party',model:'chosen'})
})

test('disabled routing restores an owned image route, then preserves user model', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  t.configure({routing:false})
  t.insert(agent,text())
  t.done(agent)
  assert.equal(t.claim(agent).model.provider,'deepseek-official')
})

test('offloaded image is not used to auto-select a vision provider', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image(undefined,true))
  t.run(agent)
  assert.equal(t.claim(agent).model.provider,'deepseek-official')
  assert.equal(t.log.select.length,0)
})

test('unavailable adapter and projection fail closed without inventing a route', () => {
  const t=harness({adapters:['deepseek-official']})
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  assert.equal(t.claim(agent).model.provider,'deepseek-official')
  const noInbox=harness({noProjection:true})
  const another=noInbox.agent()
  noInbox.insert(another,image())
  noInbox.run(another)
  assert.equal(another.model.current().provider,'deepseek-official')
  assert.equal(noInbox.log.warnings.length,1)
})

test('legacy Agent without model selector remains outside modern routing', () => {
  const t=harness()
  const agent={session:{},status:'idle'}
  t.emit('agent/status',{agent,status:'running'})
  t.emit('agent/inbox/inserted',{agent,message:image()})
  assert.equal(t.coordinator.nativeModel(agent),undefined)
  assert.equal(t.log.select.length,0)
})

test('unloading removes Agent-owned routing record without altering user selection', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  t.emit('agent/disposed',{agent})
  agent.model.select({provider:'deepseek-official',model:'chosen'})
  t.insert(agent,text())
  t.done(agent)
  assert.deepEqual(t.claim(agent).model,{provider:'deepseek-official',model:'chosen'})
})

test('default tool-only mode activates deep tools before RC1 tool admission without switching model', () => {
  const t=harness({routing:false})
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  const request=t.claim(agent)
  assert.equal(request.model.provider,'deepseek-official')
  assert.equal(t.log.deepToolActivations>=1,true)
  assert.equal(t.log.select.length,0)
})

test('explicit manual selection of a different vision adapter is never treated as auto reverse routing', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  agent.model.select({provider:'vision-http',model:'visual-model'})
  t.insert(agent,text())
  t.done(agent)
  assert.deepEqual(t.claim(agent).model,{provider:'vision-http',model:'visual-model'})
})

test('RC1 same-route no-op emits no manual intent and preserves DVR-owned restoration', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  const chosen=agent.model.current()
  const before=t.log.select.length
  agent.model.select(chosen)
  assert.equal(t.log.select.length,before,'identical Host model selection does not append')
  t.insert(agent,text())
  t.done(agent)
  assert.deepEqual(t.claim(agent).model,{provider:'deepseek-official',model:'deepseek-v4-pro',reasoningEffort:'high'})
})

test('next-turn arriving just after turn-stopping is selected before the next preStep', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  t.done(agent)
  t.insert(agent,text())
  assert.equal(t.claim(agent).model.provider,'deepseek-official')
})
test('late next-step steer after selecting next-turn restores active turn authority', () => {
  const t=harness()
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  t.insert(agent,text(),'next-turn')
  t.done(agent)
  assert.equal(agent.model.current().provider,'deepseek-official')
  t.insert(agent,text(),'next-step')
  assert.equal(t.claim(agent,'next-step').model.provider,'vision-chain')
  t.done(agent)
  assert.equal(t.claim(agent).model.provider,'deepseek-official')
})

test('reverseRouting=false retains visual model for subsequent text (legacy setting parity)', () => {
  const t=harness({routing:true,reverse:false})
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  const first=t.claim(agent)
  assert.equal(first.model.provider,'vision-chain')
  t.insert(agent,text())
  t.done(agent)
  const second=t.claim(agent)
  assert.deepEqual(second.model,first.model)
  assert.equal(t.log.select.length,1)
})
test('turning off whole-turn routing restores user model even when reverseRouting=false', () => {
  const t=harness({routing:true,reverse:false})
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  t.configure({routing:false})
  t.insert(agent,text())
  t.done(agent)
  assert.equal(t.claim(agent).model.provider,'deepseek-official')
})

test('early tool mount failure does not strand an accepted inbox message before Host wake', () => {
  const t=harness({throwActivation:true})
  const agent=t.agent()
  assert.doesNotThrow(() => t.insert(agent,image()))
  assert.doesNotThrow(() => t.run(agent))
  const step=t.claim(agent)
  assert.equal(step.messages.length,1)
  assert.equal(step.model.provider,'deepseek-official','failed mounting must not pretend visual routing succeeded')
  assert.equal(t.log.warnings.length,1)
  assert.match(String(t.log.warnings[0][1]),/tool mount fault/)
})
test('malformed dynamic route config never vetoes Host wake or drops a queued image', () => {
  const t=harness({throwPairs:true})
  const agent=t.agent()
  assert.doesNotThrow(() => t.insert(agent,image()))
  assert.doesNotThrow(() => t.run(agent))
  assert.equal(t.claim(agent).messages.length,1)
  assert.equal(agent.model.current().provider,'deepseek-official')
  assert.equal(t.log.warnings.length,1)
})

test('early Hook logs redact provider credentials without changing queued message delivery', () => {
  // Assemble a synthetic provider-shaped token at runtime so source scans do
  // not mistake test-only sentinel bytes for a checked-in real credential.
  const secret = ['sk', 'proj', 'test-only-not-a-live-key', '123456789'].join('-')
  const t=harness({throwActivation:true,activationError:'upstream error Authorization: Bearer '+secret})
  const agent=t.agent()
  assert.doesNotThrow(()=>t.insert(agent,image()))
  assert.doesNotThrow(()=>t.run(agent))
  assert.equal(t.claim(agent).messages.length,1)
  assert.equal(t.log.warnings.length,1)
  const warning=JSON.stringify(t.log.warnings)
  assert.ok(warning.includes('[REDACTED]'),warning)
  assert.ok(!warning.includes(secret),'credential must not reach logs')
})

test('issue #865: absent or partial Settings can never enable cross-provider image routing', () => {
  assert.equal(explicitWholeTurnRoutingEnabled(undefined), false)
  assert.equal(explicitWholeTurnRoutingEnabled(null), false)
  assert.equal(explicitWholeTurnRoutingEnabled({}), false)
  assert.equal(explicitWholeTurnRoutingEnabled({ progressiveTools: false, routing: undefined }), false)
  assert.equal(explicitWholeTurnRoutingEnabled({ routing: false }), false)
  assert.equal(explicitWholeTurnRoutingEnabled({ routing: 1 }), false)
  assert.equal(explicitWholeTurnRoutingEnabled({ routing: 'true' }), false)
  assert.equal(explicitWholeTurnRoutingEnabled({ routing: true }), true,
    'explicitly enabled legacy whole-turn routing is still supported')
})


test('DSH 0.3 queues route images before model freeze and restore the original text route', () => {
  const t=harness({nestedInbox:true})
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  assert.deepEqual(t.claim(agent).model,{provider:'vision-chain',model:'vision-http/visual-model'})
  t.insert(agent,text())
  t.done(agent)
  assert.deepEqual(t.claim(agent).model,{provider:'deepseek-official',model:'deepseek-v4-pro',reasoningEffort:'high'})
  assert.equal(t.log.select.length,2)
})

test('DSH 0.3 claim-only images cannot trigger routing or override default tools-first mode', () => {
  const t=harness({nestedInbox:true})
  const agent=t.agent()
  t.setClaims(agent,{pending:[image()],interrupted:[image()]})
  t.insert(agent,text())
  t.run(agent)
  assert.equal(t.claim(agent).model.provider,'deepseek-official')
  assert.equal(t.log.select.length,0)
  const defaultMode=harness({nestedInbox:true,routing:false})
  const other=defaultMode.agent()
  defaultMode.insert(other,image())
  defaultMode.run(other)
  assert.equal(defaultMode.claim(other).model.provider,'deepseek-official')
  assert.equal(defaultMode.log.deepToolActivations>=1,true)
  assert.equal(defaultMode.log.select.length,0)
})

test('unknown DSH inbox shape fails closed rather than claiming a route from stale flat fields', () => {
  const t=harness({nestedInbox:true})
  const agent=t.agent()
  t.replaceInbox(agent,{queues:{'next-turn':[image()]},'next-turn':[image()],'next-step':[]})
  t.run(agent)
  assert.equal(agent.model.current().provider,'deepseek-official')
  assert.equal(t.log.select.length,0)
  assert.equal(t.log.warnings.length,1)
})

test('DSH 0.3 valid empty queues never consume flat shadows or pending claims', () => {
  const t=harness({nestedInbox:true})
  const agent=t.agent()
  const stale=image()
  t.replaceInbox(agent,{queues:{'next-turn':[],'next-step':[]},
    'next-turn':[stale],'next-step':[],claim:{pending:[stale],interrupted:[]}})
  t.emit('agent/inbox/inserted',{agent,message:stale})
  t.run(agent)
  assert.equal(agent.model.current().provider,'deepseek-official')
  assert.equal(t.log.select.length,0)
})

test('DSH 0.3 pending next-step images retain precedence over next-turn text and manual selection', () => {
  const t=harness({nestedInbox:true,adapters:['vision-chain','deepseek-official','third-party','vision-http']})
  const agent=t.agent()
  t.insert(agent,image())
  t.run(agent)
  t.claim(agent)
  t.insert(agent,image(),'next-step')
  t.insert(agent,text(),'next-turn')
  assert.equal(t.claim(agent,'next-step').model.provider,'vision-chain')
  agent.model.select({provider:'third-party',model:'chosen'})
  t.done(agent)
  assert.deepEqual(t.claim(agent).model,{provider:'third-party',model:'chosen'})
})


test('early auto-mount honors explicit off, Session authority, and no-image controls', () => {
  for (const options of [
    { autoActivate:false },
    { earlyAllowed: () => false },
    { earlyAllowed: () => false, structured:true },
    { tool:false },
  ]) {
    const t=harness({nestedInbox:true,routing:false,...options})
    const agent=t.agent()
    t.insert(agent,image())
    t.run(agent)
    assert.equal(t.claim(agent).model.provider,'deepseek-official')
    assert.equal(t.log.deepToolActivations,0)
  }
  const t=harness({nestedInbox:true,routing:false,earlyAllowed:()=>true})
  const agent=t.agent()
  t.insert(agent,text())
  t.run(agent)
  assert.equal(t.claim(agent).model.provider,'deepseek-official')
  assert.equal(t.log.deepToolActivations,0)
  t.insert(agent,image())
  t.run(agent)
  assert.equal(t.claim(agent).model.provider,'deepseek-official')
  assert.ok(t.log.deepToolActivations>=1)
})
