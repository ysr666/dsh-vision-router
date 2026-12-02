import process from 'node:process'

function launchEnvironmentCredential(ctx, ref) {
  try {
    const launchEnvironment = ctx?.get?.('launchEnvironment')
    if (launchEnvironment !== undefined) {
      const hit = launchEnvironment?.get?.(ref)
      return hit && typeof hit.value === 'string' && hit.value.length > 0 ? hit.value : undefined
    }
  } catch {
    return undefined
  }
  // Compositions that did not boot through the DSH launcher have no immutable
  // launch-environment snapshot. In that legacy/test posture, process.env is
  // the launch environment just as DSH's launchEnvironmentOf(ctx) fallback is.
  const ambient = process.env[ref]
  return typeof ambient === 'string' && ambient.length > 0 ? ambient : undefined
}

export async function resolveNamedProviderCredential(ctx, ref) {
  if (typeof ref !== 'string' || ref === '') {
    return { required: false, value: undefined, source: 'none' }
  }

  let credentials
  try {
    credentials = ctx?.get?.('credentials')
  } catch {
    return { required: true, value: undefined, source: 'credentials-error' }
  }

  // Match llm-pi-ai's credential ownership exactly. Once the credentials seam
  // exists, a named ref belongs to it: a miss/error must NOT fall through to a
  // possibly unrelated ambient key. This also keeps live discovery from
  // probing an authenticated endpoint anonymously while the service is still
  // mounting during startup.
  if (credentials !== undefined) {
    try {
      const hit = await credentials?.resolve?.(ref)
      if (hit && typeof hit.value === 'string' && hit.value.length > 0) {
        return { required: true, value: hit.value, source: 'credentials' }
      }
      return { required: true, value: undefined, source: 'credentials-miss' }
    } catch {
      return { required: true, value: undefined, source: 'credentials-error' }
    }
  }

  const value = launchEnvironmentCredential(ctx, ref)
  return {
    required: true,
    value,
    source: value === undefined ? 'launch-environment-miss' : 'launch-environment',
  }
}

// Only an unnamed route may use its registered provider's native auth.
export async function resolveChannelProviderCredential(ctx, plan) {
  const named = await resolveNamedProviderCredential(ctx, plan?.transport?.apiKeyEnv)
  if (named.required) return named.value
  try {
    const auth = plan?.resolvedProfile?.piProvider?.auth?.apiKey
    if (typeof auth?.resolve === 'function') {
      const hit = await auth.resolve({ credential: undefined })
      const value = hit?.auth?.apiKey
      if (typeof value === 'string' && value.length > 0) return value
    }
  } catch {
    // No native credential is available.
  }
  return undefined
}
