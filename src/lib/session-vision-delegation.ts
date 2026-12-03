import {
  delegatedSessionVisionPolicy,
  type SessionVisionPolicy,
  type SessionVisionPolicyStore,
} from './session-vision-policy.js'

export interface SessionVisionDelegationAgent {
  readonly id: string
}

export interface SessionVisionAuthoritySnapshot {
  readonly enabled: boolean
}

export type ResolveSessionVisionAuthority<A extends SessionVisionDelegationAgent> =
  (agent: A) => SessionVisionAuthoritySnapshot

export type SessionVisionDelegationResult =
  | Readonly<{ status: 'existing'; policy: Readonly<SessionVisionPolicy> }>
  | Readonly<{ status: 'materialized'; policy: Readonly<SessionVisionPolicy> }>
  | Readonly<{ status: 'skipped' }>

/**
 * Materialize one child-local DVR policy snapshot at the delegation boundary.
 *
 * Child-local durable truth wins when it already exists. Otherwise the direct
 * parent's durable policy wins over route-derived compatibility authority, and
 * the resulting enabled bit is copied into the child as a delegation snapshot.
 * Later parent changes therefore cannot retroactively mutate an existing child.
 */
export async function materializeDelegatedSessionVisionPolicy<
  A extends SessionVisionDelegationAgent,
>(
  store: SessionVisionPolicyStore,
  parent: A,
  child: A,
  resolveParentAuthority: ResolveSessionVisionAuthority<A>,
  stillOwned: () => boolean = () => true,
): Promise<SessionVisionDelegationResult> {
  if (parent.id === child.id) {
    throw new TypeError('Session Vision delegation requires distinct parent and child ids')
  }

  const existing = store.get(child.id)
  if (existing !== undefined) {
    return Object.freeze({ status: 'existing', policy: existing })
  }

  if (!stillOwned() || store.isUnverified?.(child.id) || store.isUnverified?.(parent.id)) {
    return Object.freeze({ status: 'skipped' })
  }
  const parentEnabled = () => store.get(parent.id)?.enabled ?? resolveParentAuthority(parent).enabled
  const enabled = parentEnabled()
  const candidate = delegatedSessionVisionPolicy(enabled, parent.id)
  const guard = () => stillOwned() && !store.isUnverified?.(parent.id)
    && !store.isUnverified?.(child.id) && store.get(child.id) === undefined
    && parentEnabled() === enabled
  if (!guard()) return Object.freeze({ status: 'skipped' })
  // The runtime durable store holds the grant unpublished while storage is
  // pending; it revalidates this exact creation edge before publishing.
  if (store.durable === true || (typeof store.initializeDurablyIfAbsent === 'function' && store.canInitializeVolatile !== true)) {
    if (typeof store.initializeDurablyIfAbsent !== 'function') return Object.freeze({ status: 'skipped' })
    const policy = await store.initializeDurablyIfAbsent(child.id, candidate, guard)
    return policy === undefined
      ? Object.freeze({ status: 'skipped' })
      : Object.freeze({ status: 'materialized', policy })
  }
  const policy = await store.set(child.id, candidate)
  return Object.freeze({ status: 'materialized', policy })
}
