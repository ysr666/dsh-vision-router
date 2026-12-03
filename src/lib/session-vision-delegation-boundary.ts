import {
  materializeDelegatedSessionVisionPolicy,
  type ResolveSessionVisionAuthority,
  type SessionVisionDelegationAgent,
} from './session-vision-delegation.js'
import type { SessionVisionPolicyStore } from './session-vision-policy.js'

export interface SessionVisionDelegationAgentRegistry<A extends SessionVisionDelegationAgent> {
  currentInitiator(): A | undefined
  isOwnedBy(id: string, owner: A): boolean
}

export interface SessionVisionDelegationContext<A extends SessionVisionDelegationAgent> {
  readonly agents?: Partial<SessionVisionDelegationAgentRegistry<A>>
  on?(
    event: 'agent/created',
    listener: (event: Readonly<{ agent: A }>) => Promise<void> | void,
    options?: { global: boolean },
  ): unknown
}

/**
 * Materialize inherited DVR authority for exact runtime-owned child Agents.
 *
 * DSH awaits serial `agent/created` listeners before releasing queued work,
 * so the snapshot is durable before the child can assemble its first prompt.
 * Runtime ownership is revalidated with `agents.isOwnedBy`; ambient initiator
 * presence alone is never treated as delegation authority.
 */
export function installSessionVisionDelegationBoundary<
  A extends SessionVisionDelegationAgent,
>(
  ctx: SessionVisionDelegationContext<A>,
  store: SessionVisionPolicyStore,
  resolveParentAuthority: ResolveSessionVisionAuthority<A>,
): boolean {
  const currentInitiator = ctx.agents?.currentInitiator
  const isOwnedBy = ctx.agents?.isOwnedBy
  const on = ctx.on
  if (
    typeof currentInitiator !== 'function'
    || typeof isOwnedBy !== 'function'
    || typeof on !== 'function'
  ) {
    return false
  }

  // Host creation is emitted through the exact Agent carrier. The DVR
  // generation is an independent fiber; this observer must receive all
  // creation edges, while delegation authority still requires isOwnedBy.
  on.call(ctx, 'agent/created', async ({ agent: child }) => {
    const parent = currentInitiator.call(ctx.agents)
    const owned = () => parent !== undefined && parent.id !== child.id
      && ctx.agents?.currentInitiator?.() === parent
      && ctx.agents?.isOwnedBy?.(child.id, parent) === true
    const originallyOwned = owned()
    if (typeof store.hydrate === 'function') {
      await store.hydrate(child.id)
    }

    if (parent === undefined || !originallyOwned || !owned()) return

    if (typeof store.hydrate === 'function') {
      await store.hydrate(parent.id)
    }

    // A cold child may already own a durable OFF decision. Do not overwrite
    // an unreadable record with inherited authority, even from a verified parent.
    if (!owned() || store.isUnverified?.(child.id) || store.isUnverified?.(parent.id)) return
    await materializeDelegatedSessionVisionPolicy(
      store,
      parent,
      child,
      resolveParentAuthority,
      owned,
    )
  }, { global: true })
  return true
}
