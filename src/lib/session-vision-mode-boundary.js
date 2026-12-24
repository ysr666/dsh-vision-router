import { currentSessionVisionPolicy } from './native-image-coexistence.js'
import { userSessionVisionPolicy } from './session-vision-policy.js'
import { createNativeVisionPolicyMutator, installNativeVisionPolicyCommand } from './native-vision-policy-command.js'
import { installNativeVisionControlRemote } from './native-vision-control-remote.js'
import { nativeControlSelection, nativeControlTargetCurrent, resolveNativeControlTarget } from './native-vision-control-state.js'
import {
  clearSessionVisionModeAuthorityForAgent,
  rememberSessionVisionModeAssemblyAuthorityForAgent,
  resolveSessionVisionModeAuthority,
  sessionVisionPolicyForAuthority,
  sessionVisionModeAuthorityForAgent,
  UNVERIFIED_SESSION_VISION_POLICY,
  runWithSessionVisionModeAuthority,
  takeSessionVisionModeAssemblyAuthorityForAgent,
  visionModeEnabledForAgent,
} from './session-vision-mode-authority.js'

const MODE_SYNC_VARIABLE = 'vision_router_mode_sync'
const VISION_ROUTER_TOOL_OWNER = Symbol.for('dsh-vision-router.tool-owner')
const SCOPED_VISIBILITY = Symbol.for('dsh-vision-router.tool-visibility')
const supportsScopedInclusion = tools => typeof tools?.setRoot === 'function' && typeof tools?.include === 'function'
const MOUNTED_TOOL_NAMES = Symbol.for('dsh-vision-router.mounted-tool-names')

function isObject(value) {
  return value !== null && typeof value === 'object'
}

function assemblyAgent(context) {
  if (isObject(context?.agent) && isObject(context.agent.session)) return context.agent
  // DSH rc.7/rc.8 pass the Agent through AssembleContext.scope. Newer Hosts
  // declaration-merge context.agent as well. Accept scope only when it is
  // unmistakably an Agent so standing/scopeless assemblies cannot manufacture
  // Session authority.
  if (isObject(context?.scope) && isObject(context.scope.session)) return context.scope
  return undefined
}

function isStepAssembly(context) {
  // The Agent loop supplies the turn's AbortSignal to SystemPrompt. Diagnostic,
  // presentation and standing assemblies may carry the same Agent/scope but no
  // request signal. Only a real loop assembly may stage next-step authority or
  // mutate that Agent's scoped tool mask.
  return isObject(context) && context.signal !== undefined
}

function liveConfig(ctx, fallback) {
  try {
    const settings = ctx?.get?.('settings')
    const value = settings?.get?.('vision-router')
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    // Composition config stays authoritative while Settings is unavailable.
  }
  return fallback && typeof fallback === 'object' && !Array.isArray(fallback) ? fallback : {}
}

function visionToolSurfaceEnabled(ctx, config, authority) {
  return authority?.enabled === true && liveConfig(ctx, config).tool !== false
}

function visionModeDisabledError(name) {
  const error = new Error(
    `${name}: Vision mode is off for this Session; enable the composer Vision control before using Vision Router tools`,
  )
  error.code = 'VISION_MODE_DISABLED'
  return error
}

function ownedVisionToolNames(owned) {
  return [...owned.keys()].sort()
}

function restrictableOwnedVisionToolNames(tools, owned) {
  const names = ownedVisionToolNames(owned)
  // New Host roots distinguish inherited registrations from model entries.
  // A PTC root returns only run_code from get/getAll; testing get(name)
  // for each nested tool would silently skip every permission restriction.
  if (typeof tools?.setRoot === 'function') {
    const mounted = tools[MOUNTED_TOOL_NAMES]
    if (typeof mounted === 'function') {
      try {
        const actual = new Set(mounted.call(tools))
        return names.filter(name => actual.has(name))
      } catch {
        // Preserve the conservative restriction if the local mount ledger
        // cannot be read. Modern Host permits denies of future names.
      }
    }
    return names
  }
  const get = tools?.get
  if (typeof get !== 'function') return names

  const active = []
  for (const name of names) {
    try {
      // DSH restrict() accepts only names that exist in the current global
      // registry. Logical DVR ownership is broader: an intermediate boundary
      // may capture a conditional definition without mounting it yet
      // (vision_screenshot is the canonical example).
      const definition = get.call(tools, name)
      if (definition?.[VISION_ROUTER_TOOL_OWNER] === true) active.push(name)
    } catch {
      // Older/partial Hosts may not offer a safely readable registry view.
      // Preserve the historical fail-closed path there; per-name fallback
      // below still prevents one bad entry from exposing every other tool.
      return names
    }
  }
  return active
}

function assemblyOwnedVisionToolNames(registryTools, scopedTools, owned, agent) {
  const active = restrictableOwnedVisionToolNames(registryTools, owned)
  const scopedGet = scopedTools?.get
  if (typeof scopedGet !== 'function') return new Set(active)

  const projected = new Set()
  for (const name of active) {
    try {
      // DSH RC3 get(name, scope) defaults to the *global* view, even when
      // accessed through agent.ctx.tools. Supply the actual Agent to preserve
      // foreign Agent-scoped shadows of DVR global tool names.
      const visible = scopedGet.call(scopedTools, name, agent)
      // A foreign Agent-scoped definition is allowed to shadow DVR's global
      // name. DSH restrictions deliberately leave scoped registrations visible,
      // so the final assembly projection must preserve the same boundary.
      if (
        visible === undefined
        || visible?.[VISION_ROUTER_TOOL_OWNER] === true
      ) {
        projected.add(name)
      }
    } catch {
      // If the scoped view cannot be read, keep the conservative global DVR
      // projection. This support-window fallback hides only a name whose global
      // registration is proven DVR-owned.
      projected.add(name)
    }
  }
  return projected
}

function rememberOwnedTool(owned, name) {
  owned.set(name, (owned.get(name) ?? 0) + 1)
}

function forgetOwnedTool(owned, name) {
  const count = owned.get(name) ?? 0
  if (count <= 1) owned.delete(name)
  else owned.set(name, count - 1)
}

function disposeHeldRestriction(held) {
  if (!held) return
  const disposers = Array.isArray(held.disposers)
    ? held.disposers
    : typeof held.dispose === 'function'
      ? [held.dispose]
      : []
  for (let index = disposers.length - 1; index >= 0; index -= 1) {
    try { disposers[index]?.() } catch {}
  }
}

function releaseAgentToolRestriction(agent, restrictions, activeRestrictions) {
  if (!isObject(agent)) return
  const held = restrictions.get(agent)
  if (!held) return
  disposeHeldRestriction(held)
  activeRestrictions?.delete(held)
  restrictions.delete(agent)
}

function rememberAgentToolRestriction(agent, restrictions, activeRestrictions, held) {
  restrictions.set(agent, held)
  activeRestrictions?.add(held)
}

function releaseAllAgentToolRestrictions(activeRestrictions) {
  if (!(activeRestrictions instanceof Set)) return
  for (const held of activeRestrictions) disposeHeldRestriction(held)
  activeRestrictions.clear()
}

function restrictionFailureLabel(error) {
  const name =
    typeof error?.name === 'string' && error.name !== ''
      ? error.name
      : 'Error'
  const code =
    typeof error?.code === 'string' && error.code !== ''
      ? `/${error.code}`
      : ''
  return `${name}${code}`
}

function warnRestrictionFailure(agent, error, deny, failed = deny) {
  try {
    agent?.ctx?.logger?.warn?.(
      'vision-router: failed to restrict Session vision tools while Vision mode is off: %s (attempted=%s failed=%s)',
      restrictionFailureLabel(error),
      String(deny.length),
      failed.join(','),
    )
  } catch {}
}

// Cordis can keep an Agent in the registry while its scope is unloading.
// PENDING/LOADING can legitimately own effects; only reject retired scopes.
// Missing fiber metadata on older/test Hosts preserves capability fallback.
function retiredAgentScope(ctx) {
  const fiber = ctx?.fiber
  return fiber?.uid === null || fiber?.state === 4 || fiber?.state === 5
}

function syncAgentToolRestriction(agent, enabled, restrictions, owned, registryTools, activeRestrictions, generationAlive) {
  if (!isObject(agent)) return
  const agentCtx = agent.ctx
  const owner = agentCtx?.fiber ?? agentCtx
  const ownerAlive = () => generationAlive() && !retiredAgentScope(agentCtx) && (agent.ctx?.fiber ?? agent.ctx) === owner
  if (enabled || !ownerAlive()) {
    releaseAgentToolRestriction(agent, restrictions, activeRestrictions)
    return
  }

  const tools = agentCtx?.tools
  const restrict = tools?.restrict
  // Registration truth must come from the unscoped/global registry view.
  // agent.ctx.tools.get() is restriction-aware: after this boundary denies a
  // DVR tool it reads as absent for that Agent, so using it here would make a
  // later sync tear down its own restriction and re-expose the capability.
  const deny = restrictableOwnedVisionToolNames(registryTools, owned)
  if (typeof restrict !== 'function') return
  if (deny.length === 0) {
    releaseAgentToolRestriction(agent, restrictions, activeRestrictions)
    return
  }

  const held = restrictions.get(agent)
  const signature = deny.join('\u0000')
  if (held?.signature === signature && held.owner === owner) return
  releaseAgentToolRestriction(agent, restrictions, activeRestrictions)

  // Registry reads and releasing a mask may synchronously dispatch Host hooks.
  if (!ownerAlive()) return
  try {
    // Current DSH can mask all inherited plugin tools in one scoped operation.
    const dispose = restrict.call(tools, { deny })
    const held = { owner, signature, disposers: typeof dispose === 'function' ? [dispose] : [] }
    if (!ownerAlive()) disposeHeldRestriction(held)
    else rememberAgentToolRestriction(agent, restrictions, activeRestrictions, held)
    return
  } catch (combinedError) {
    // This is a lifecycle cancellation, not an invalid tool-name batch. Never
    // retry a dead scope once for every tool. Unknown active-scope failures
    // still use the existing bounded fallback and diagnostics.
    if (!ownerAlive()) return
    if (combinedError?.code === 'INACTIVE_EFFECT') {
      warnRestrictionFailure(agent, combinedError, deny)
      return
    }
    // Some support-window Hosts validate a deny list all-or-nothing. One
    // temporarily non-restrictable registration must not keep every other
    // Vision Router capability visible, so retry each owned name separately.
    const disposers = []
    const failed = []
    let interrupted = false
    for (const name of deny) {
      if (!ownerAlive()) break
      try {
        const dispose = restrict.call(tools, { deny: [name] })
        if (typeof dispose === 'function') disposers.push(dispose)
      } catch (error) {
        failed.push(name)
        if (error?.code === 'INACTIVE_EFFECT') { interrupted = true; break }
      }
    }
    if (!ownerAlive()) {
      disposeHeldRestriction({ disposers })
      return
    }
    if (disposers.length > 0) {
      rememberAgentToolRestriction(agent, restrictions, activeRestrictions, { owner, signature: interrupted ? undefined : signature, disposers })
    }
    if (failed.length > 0 || disposers.length === 0) {
      warnRestrictionFailure(agent, combinedError, deny, failed.length > 0 ? failed : deny)
    }
  }
}

function projectAssemblyTools(assembly, enabled, owned) {
  if (enabled || !isObject(assembly) || !Array.isArray(assembly.tools) || owned.size === 0) {
    return assembly
  }
  const tools = assembly.tools.filter((tool) => {
    const name = typeof tool?.name === 'string' ? tool.name : undefined
    return name === undefined || !owned.has(name)
  })
  if (tools.length === assembly.tools.length) return assembly
  return { ...assembly, tools }
}

function wrapTools(tools, ctx, config, owned, sessionPolicyForAgent) {
  if (!isObject(tools)) return tools
  return new Proxy(tools, {
    get(target, property) {
      if (property !== 'register') {
        const value = Reflect.get(target, property, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
      const register = Reflect.get(target, property, target)
      if (typeof register !== 'function') return register
      return (definition, ...rest) => {
        if (
          !definition ||
          typeof definition !== 'object' ||
          typeof definition.name !== 'string' ||
          !definition.name.startsWith('vision_') ||
          typeof definition.execute !== 'function'
        ) {
          return register.call(target, definition, ...rest)
        }
        const execute = definition.execute
        const registered = register.call(target, {
          ...definition,
          [VISION_ROUTER_TOOL_OWNER]: true,
          ...(supportsScopedInclusion(target) ? {
            [SCOPED_VISIBILITY]: agent => {
              if (agent === undefined) return true
              if (!agent?.session || typeof agent.id !== 'string') return false
              return visionToolSurfaceEnabled(ctx, config, resolveSessionVisionModeAuthority(
                ctx, agent, liveConfig(ctx, config), { sessionPolicy: sessionPolicyForAgent(agent) },
              ))
            },
          } : {}),
          async execute(args, exec) {
            const current = liveConfig(ctx, config)
            // Direct or nested tool dispatch through the modern Host must
            // carry an Agent. Never infer Session authority from a global
            // root or the presence of a program entry. Older embeddings
            // retain the historical direct-call contract.
            if (
              current.tool === false ||
              (typeof target.setRoot === 'function' && !exec?.agent) ||
              (exec?.agent && !visionModeEnabledForAgent(
                ctx,
                exec.agent,
                current,
                { sessionPolicy: sessionPolicyForAgent(exec.agent) },
              ))
            ) {
              throw visionModeDisabledError(definition.name)
            }
            return execute.call(definition, args, exec)
          },
        }, ...rest)
        rememberOwnedTool(owned, definition.name)
        if (typeof registered !== 'function') return registered
        let active = true
        return () => {
          if (!active) return
          active = false
          try {
            return registered()
          } finally {
            forgetOwnedTool(owned, definition.name)
          }
        }
      }
    },
  })
}

/**
 * Explicit Session Vision-mode authority boundary.
 *
 * DSH's per-Session model selection is the product switch: an adapter route
 * owned by Vision Router means ON; an ordinary Host route means OFF. This
 * boundary snapshots that fact at prompt assembly, keeps registration global,
 * and projects visibility/execution authority per Agent. Global `tool=false`
 * remains a second independent gate: selecting a Router route never expands a
 * capability the user disabled in Settings.
 *
 * There are two model-facing gates on purpose. Current DSH exposes
 * agent-scoped tools.restrict(), and a private prompt variable applies that mask
 * before tool providers / Code Mode SDK rendering. The authoritative
 * system-prompt/assemble waterfall then removes any owned native schemas that a
 * support-window Host still contributed despite the mask. Execution is guarded
 * again at the tool body, so stale schemas/direct dispatch cannot read images.
 *
 * Assembly snapshots are keyed by the concrete AssembleContext, not by Agent.
 * An out-of-band diagnostic assembly can therefore render the next live
 * selection without clearing or overwriting the immutable authority already
 * active for a running step. Only a request assembly carrying DSH's turn signal
 * is promoted for the immediately following agent/pre-step.
 *
 * It deliberately lives outside the retired legacy-core policy bridge, whose
 * identity-only closure contract remains frozen.
 */
// A startup notification alone is not evidence of a fresh Session: direct
// registrations and imported/forked histories must not acquire a new grant.
export async function initializeNewNativeVisionPolicy(ctx, store, event, {
  requested = false, stillAllowed = () => false,
} = {}) {
  const { agent, source, signal } = event ?? {}
  const session = agent?.session
  const id = agent?.id
  const fresh = () => requested === true && stillAllowed() === true &&
    source === 'startup' && signal != null && !signal.aborted &&
    typeof id === 'string' && id !== '' && session?.id === id &&
    session.header?.id === id && session.header?.isSeeded === false &&
    session.header?.origin === undefined && session.header?.parentSession === undefined &&
    (session.header?.delegationDepth ?? 0) === 0 &&
    session.firstLiveSeq === 0 && session.inheritedEventCount === 0 &&
    (ctx.get?.('agents') ?? ctx.agents)?.get?.(id) === agent && store?.durable === true &&
    typeof store.isUnverified === 'function' && store.isUnverified(id) === false &&
    store.get(id) === undefined
  // Log only bounded lifecycle facts when an explicitly opted-in initialization
  // is refused. Never include provider/model identifiers, session IDs or content.
  const refused = reason => {
    try { ctx.logger?.debug?.('new native Vision default not applied: %s', reason) } catch {}
    return false
  }
  let cancel
  let capabilitySignal
  try {
    if (!fresh() || session.requestHeader?.() !== undefined) return refused('creation-or-policy-precondition')
    // Do not hold up creation indefinitely when metadata lookup ignores abort.
    capabilitySignal = AbortSignal.any([signal, AbortSignal.timeout(3000)])
    const stopped = new Promise(resolve => {
      cancel = () => resolve(undefined)
      capabilitySignal.addEventListener('abort', cancel, { once: true })
      if (capabilitySignal.aborted) cancel()
    })
    const result = await Promise.race([
      resolveNativeControlTarget(ctx, agent, capabilitySignal), stopped,
    ])
    if (capabilitySignal.aborted || result?.kind !== 'native' || !fresh() ||
        !nativeControlTargetCurrent(ctx, agent, result.target) ||
        session.requestHeader?.() !== undefined) return refused('capability-or-identity-changed')
    // Persist once at the creation edge. The authority resolver never reads
    // the default. This also leaves legacy route selection and delegation alone.
    if (typeof store.initializeDurablyIfAbsent !== 'function') return refused('conditional-store-unavailable')
    const written = await store.initializeDurablyIfAbsent(id, userSessionVisionPolicy(true),
      () => fresh() && agent.session === session &&
        nativeControlTargetCurrent(ctx, agent, result.target) &&
        session.requestHeader?.() === undefined)
    if (written === undefined) return refused('conditional-initialization-lost')
    return store.durable === true && store.get(id) === written
  } catch {
    return refused('initialization-error')
  } finally {
    if (cancel) capabilitySignal?.removeEventListener('abort', cancel)
  }
}

export function installSessionVisionModeBoundary(ctx, config = {}, runtime = {}) {
  if (!isObject(ctx)) return { ctx, config }
  const restrictions = new WeakMap()
  const activeRestrictions = new Set()
  const assemblySnapshots = new WeakMap()
  const observedSelectionBySession = new WeakMap()
  const ownedVisionTools = new Map()
  const sessionVisionPolicyStore = runtime?.sessionVisionPolicyStore
  // The Host Commands API is Session-authorized; native-multimodal enhancement
  // can be selected without touching Agent.model or selecting a twin provider.
  // Host and composer share one authority and one route-generation fence.
  const nativeControlOptions = { config, toolEnabled: () => liveConfig(ctx, config).tool !== false }
  nativeControlOptions.mutate = createNativeVisionPolicyMutator(ctx, sessionVisionPolicyStore, nativeControlOptions)
  let toolsView
  let generationActive = true
  const syncRestriction = (...args) => {
    if (generationActive && !supportsScopedInclusion(ctx?.tools)) syncAgentToolRestriction(...args, () => generationActive)
  }

  // This boundary can install Agent-scoped restrictions whose lifetime exceeds
  // the plugin generation. Establish the generation owner before registering
  // prompt/event hooks that can ever create those restrictions.
  try {
    if (typeof ctx.effect === 'function') {
      ctx.effect(
        () => () => {
          generationActive = false
          releaseAllAgentToolRestrictions(activeRestrictions)
        },
        'vision-router: Session Vision restriction lifecycle',
      )
    }
  } catch {
    return { ctx, config }
  }

  installNativeVisionPolicyCommand(ctx, sessionVisionPolicyStore, nativeControlOptions)
  installNativeVisionControlRemote(ctx, sessionVisionPolicyStore, nativeControlOptions)

  const sessionPolicyForAgent = (agent) => {
    const id = typeof agent?.id === 'string' ? agent.id : ''
    if (id === '' || typeof sessionVisionPolicyStore?.get !== 'function') return undefined
    return sessionVisionPolicyForAuthority(sessionVisionPolicyStore, id)
  }

  const resolveForAgent = (agent, options = {}) => resolveSessionVisionModeAuthority(
    ctx,
    agent,
    liveConfig(ctx, config),
    {
      ...options,
      sessionPolicy: options.sessionPolicy ?? sessionPolicyForAgent(agent),
    },
  )

  const clearAgent = (agent) => {
    clearSessionVisionModeAuthorityForAgent(agent)
  }

  const syncForAgent = (agent) => {
    if (!isObject(agent)) return
    const authority = resolveForAgent(agent)
    if (isObject(agent.session) && !observedSelectionBySession.has(agent.session)) {
      const initial = nativeControlSelection(agent) ?? authority.route
      if (initial) observedSelectionBySession.set(agent.session, initial)
    }
    syncRestriction(
      agent,
      visionToolSurfaceEnabled(ctx, config, authority),
      restrictions,
      ownedVisionTools,
      ctx?.tools,
      activeRestrictions,
    )
  }

  const captureForAssembly = (context) => {
    if (!isObject(context)) return undefined
    const agent = assemblyAgent(context)
    if (!isObject(agent)) return undefined
    const authority = resolveForAgent(agent)
    assemblySnapshots.set(context, authority)
    if (isStepAssembly(context)) {
      // Stage the next step without touching agentAuthorities: a previous step
      // may still be executing tools under its already-promoted snapshot.
      rememberSessionVisionModeAssemblyAuthorityForAgent(authority, agent)
      syncRestriction(
        agent,
        visionToolSurfaceEnabled(ctx, config, authority),
        restrictions,
        ownedVisionTools,
        ctx?.tools,
        activeRestrictions,
      )
    }
    return authority
  }

  // DSH evaluates prompt variables synchronously before tool providers. The
  // side effect therefore updates scoped visibility before native schemas and
  // Code Mode's tools:sdk are generated for real Agent-loop assemblies. The
  // returned variable is unused and never reaches the model.
  try {
    const systemPrompt = ctx?.get?.('systemPrompt')
    if (typeof systemPrompt?.variable === 'function') {
      systemPrompt.variable(MODE_SYNC_VARIABLE, (context) => {
        captureForAssembly(context)
        return ''
      })
    }
  } catch {
    // The final assembly projection and execution guard below remain available
    // on minimum/support-window Hosts without prompt variables.
  }

  // The returned assembly is the model-facing authority in DSH. Filter only
  // definitions that were registered through this plugin boundary; a foreign
  // plugin is free to own a vision_* name without being coupled to our switch.
  try {
    ctx.on?.('system-prompt/assemble', async (assembly, context, next) => {
      const agent = assemblyAgent(context)
      let authority = isObject(context) ? assemblySnapshots.get(context) : undefined
      if (!authority && isObject(context)) authority = captureForAssembly(context)
      if (!authority && isObject(agent)) authority = resolveForAgent(agent)
      const transformed = typeof next === 'function' ? await next() : assembly
      const projectedOwned =
        ctx?.tools
          ? assemblyOwnedVisionToolNames(ctx.tools, agent?.ctx?.tools, ownedVisionTools, agent)
          : ownedVisionTools
      return projectAssemblyTools(
        transformed,
        visionToolSurfaceEnabled(ctx, config, authority),
        projectedOwned,
      )
    })
  } catch {
    // Pre-step/execution guards still fail closed on Hosts without this event.
  }

  // A waking Agent enters `running` before its first prompt/tool assembly.
  // Refresh visibility there as an early fallback, but do not persist the step
  // snapshot until prompt assembly itself: a picker change between wakeup and
  // assembly must still win for that request.
  try {
    ctx.on?.('agent/status', ({ agent, status }) => {
      if (status === 'running') {
        clearAgent(agent)
        syncForAgent(agent)
      } else if (status === 'idle') {
        clearAgent(agent)
      }
    }, { global: true })
    ctx.on?.('agent/created', (event) => {
      const { agent } = event
      const initialConfig = liveConfig(ctx, config)
      const requested = initialConfig.visionOnByDefault === true && initialConfig.tool !== false
      clearAgent(agent)
      const id = typeof agent?.id === 'string' ? agent.id : ''
      const hydrate = sessionVisionPolicyStore?.hydrate
      if (id !== '' && agent.session?.id === id
        && sessionVisionPolicyStore?.durable === true && typeof hydrate === 'function') {
        // Creation is serial, but independent listener ordering is not
        // authority. Restore the sidecar before projecting this Agent even
        // if the delegation observer has not run yet.
        return Promise.resolve(hydrate.call(sessionVisionPolicyStore, id)).then(async () => {
          if (!generationActive) return
          if (requested) await initializeNewNativeVisionPolicy(ctx, sessionVisionPolicyStore, event, {
            requested,
            stillAllowed: () => {
              const current = liveConfig(ctx, config)
              return generationActive && current.visionOnByDefault === true && current.tool !== false
            },
          })
          if (generationActive) syncForAgent(agent)
        })
      }
      syncForAgent(agent)
    }, { global: true })
    ctx.on?.('agent/disposed', ({ agent }) => {
      nativeControlOptions.mutate.retireAgent(agent)
      clearAgent(agent)
      releaseAgentToolRestriction(agent, restrictions, activeRestrictions)
      const id = typeof agent?.id === 'string' ? agent.id : ''
      if (id !== '') {
        try { sessionVisionPolicyStore?.release?.(id) } catch {}
      }
    }, { global: true })

    // DSH persists explicit composer/model-picker intent as model/selection.
    // Materialize the matching DVR Session authority from that exact durable
    // event so a delegated snapshot can always be overridden by a later user
    // choice. Route-derived compatibility remains the fallback until a Session
    // has made an explicit selection. This is a cross-Agent Session observer:
    // a Host-owned scoped carrier must not filter out the plugin fiber.
    ctx.on?.('session/event', (session, event) => {
      if (!isObject(session) || event?.type !== 'model/selection') return
      const id = typeof session.id === 'string' ? session.id : ''
      const route = event.data
      if (id === '' || typeof route?.provider !== 'string' || !route.provider ||
          typeof route?.model !== 'string' || !route.model) return
      const previous = observedSelectionBySession.get(session)
      const sameRoute = previous?.provider === route.provider && previous?.model === route.model
      observedSelectionBySession.set(session, { provider: route.provider, model: route.model })
      if (!sameRoute) nativeControlOptions.mutate.invalidateSession(session)
      if (typeof sessionVisionPolicyStore?.set !== 'function') return
      // An effort-only model/selection event does not change the route.
      // Preserve the user policy; a deliberate route change still restores
      // legacy route authority and overrides inherited delegation snapshots.
      const currentPolicy = sessionPolicyForAgent({ id })
      if (sameRoute && (currentPolicy?.source === 'user'
        || currentPolicy === UNVERIFIED_SESSION_VISION_POLICY
        || (currentPolicy === undefined && sessionVisionPolicyStore.durable === true))) return
      const authority = resolveSessionVisionModeAuthority(
        ctx,
        { id, session },
        liveConfig(ctx, config),
        { route: event.data },
      )
      void sessionVisionPolicyStore
        .set(id, userSessionVisionPolicy(authority.enabled))
        .catch(() => {})
    }, { global: true })
  } catch {
    // Minimum Hosts may not expose every lifecycle event. Prompt assembly and
    // execution guards preserve the safety boundary without making apply fail.
  }

  const wrapped = new Proxy(ctx, {
    get(target, property) {
      if (property === 'tools') {
        if (!toolsView) {
          toolsView = wrapTools(
            Reflect.get(target, property, target),
            target,
            config,
            ownedVisionTools,
            sessionPolicyForAgent,
          )
        }
        return toolsView
      }
      if (property === 'on') {
        const on = Reflect.get(target, property, target)
        if (typeof on !== 'function') return on
        return (event, handler, ...rest) => {
          if (event !== 'agent/pre-step' || typeof handler !== 'function') {
            return on.call(target, event, handler, ...rest)
          }
          return on.call(target, event, async function sessionVisionModeAwarePreStep(payload, next) {
            const agent = payload?.agent
            // Prompt assembly is the DSH selection-snapshot boundary. Consume
            // exactly that staged snapshot here; direct/minimum Host pre-step
            // calls resolve fresh authority instead of reusing an old step.
            const authority = takeSessionVisionModeAssemblyAuthorityForAgent(agent)
              ?? resolveSessionVisionModeAuthority(
                target,
                agent,
                liveConfig(target, config),
                {
                  turn: payload?.turn,
                  visionPolicy: currentSessionVisionPolicy(),
                  sessionPolicy: sessionPolicyForAgent(agent),
                },
              )
            syncRestriction(
              agent,
              visionToolSurfaceEnabled(target, config, authority),
              restrictions,
              ownedVisionTools,
              target?.tools,
              activeRestrictions,
            )
            return runWithSessionVisionModeAuthority(
              authority,
              agent,
              async () => {
                if (generationActive && runtime?.prepareOllamaImageStep) {
                  await runtime.prepareOllamaImageStep(payload, authority, currentSessionVisionPolicy())
                }
                return handler.call(this, payload, next)
              },
            )
          }, ...rest)
        }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

  const existingAgents = () => {
    try {
      const registry = ctx.get?.('agents')
      const agents = typeof registry?.list === 'function' ? registry.list() : undefined
      return Array.isArray(agents) ? agents : []
    } catch {
      return []
    }
  }

  // An existing Agent does not emit agent/created when DVR alone is
  // reloaded. Hydrate the new generation's hot sidecar BEFORE Core
  // registers vision tools, otherwise route fallback replaces explicit
  // user policy and PTC freezes the wrong SDK. No durable store or no live
  // Agents preserves the ordinary synchronous Core apply contract.
  const withHydratedExistingAgents = (invoke) => {
    if (sessionVisionPolicyStore?.durable !== true
      || typeof sessionVisionPolicyStore.hydrate !== 'function') return invoke()
    const ids = new Set()
    for (const agent of existingAgents()) {
      const id = typeof agent?.id === 'string' ? agent.id : ''
      if (id === '' || agent.session?.id !== id) continue
      ids.add(id)
      // Seed route identity before I/O so a concurrent effort-only picker
      // event is not mistaken for a deliberate route switch.
      const selection = nativeControlSelection(agent) ?? resolveForAgent(agent).route
      if (selection && !observedSelectionBySession.has(agent.session)) {
        observedSelectionBySession.set(agent.session, selection)
      }
    }
    if (ids.size === 0) return invoke()
    return Promise.all([...ids].map(id => sessionVisionPolicyStore.hydrate(id))).then(() => {
      if (!generationActive) throw new Error('Session Vision generation disposed during policy hydration')
      return invoke()
    })
  }

  // After HMR the old plugin generation releases its Agent-scoped masks.
  // Reconcile agents that were already alive before this generation mounted:
  // otherwise their OFF scopes see newly registered global DVR schemas until
  // the next agent/status or prompt-assembly event.
  const reconcileExistingAgents = () => {
    for (const agent of existingAgents()) {
      try {
        syncForAgent(agent)
      } catch {
        // Older Hosts may not expose the same Agent registry seams. Keep the
        // execution guard and ordinary per-step synchronization authoritative.
      }
    }
  }

  // The real early Host inbox/status hook must use this same Session policy
  // before ToolStep captures declarations. No mount on ordinary/native OFF
  // routes or an unverified durable policy.
  const deepToolsAllowed = (agent, frozen = false) => generationActive && isObject(agent)
    && visionToolSurfaceEnabled(ctx, config, frozen
      ? sessionVisionModeAuthorityForAgent(agent) : resolveForAgent(agent))
  // Read original live Settings, not the legacy Core's intentionally suppressed facade.
  const autoActivateOnImageEnabled = () => liveConfig(ctx, config).autoActivateOnImage !== false
  return { ctx: wrapped, config, reconcileExistingAgents, withHydratedExistingAgents, deepToolsAllowed, autoActivateOnImageEnabled }
}
