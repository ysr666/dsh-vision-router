function plainProviderMap(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

/**
 * Host-side provider profiles have two possible homes on a real DSH host:
 *  - the settings service (some Host lines mirror a plugin's config there), and
 *  - the profile configuration owned by the Host config editor, which is where
 *    DSH 0.2.0-rc.2 keeps `llm-pi-ai.providers` (the Models page writes them
 *    back to the profile patch, never to a settings section).
 * Reading only the settings section made live discovery a dead path on that
 * Host: `configuredProviderTransports()` returned `[]` and no `/models` probe
 * could ever run.
 */
function configEditorProviders(ctx) {
  try {
    const editor = ctx?.get?.('configEditor')
    if (editor === undefined || typeof editor.configuration !== 'function') return undefined
    const rows = editor.configuration()
    if (!Array.isArray(rows)) return undefined
    const row = rows.find((candidate) => {
      const options = candidate?.entry?.options
      return options?.id === 'llm-pi-ai' || options?.name === '@deepseek-ai/dsh-llm-pi-ai'
    })
    if (row === undefined) return undefined
    // The row exists, so an absent/empty providers map means "no providers are
    // configured" — authoritative, which lets the cache drop removed entries.
    // Only a missing row or an unavailable editor stays non-authoritative, so a
    // transient read can never delete evidence.
    const inherited = plainProviderMap(row.inherited?.providers) ?? {}
    const override = plainProviderMap(row.override?.providers) ?? {}
    return { ...inherited, ...override }
  } catch {
    return undefined
  }
}

export function legacyPiProfilesState(ctx) {
  try {
    const settings = ctx?.get?.('settings')
    if (settings && typeof settings.get === 'function') {
      const value = settings.get('llm-pi-ai')
      const providers = plainProviderMap(value?.providers)
      if (providers !== undefined) return { authoritative: true, providers }
    }
  } catch {
    // Fall through to the profile-configuration source below.
  }
  const fromEditor = configEditorProviders(ctx)
  if (fromEditor !== undefined) return { authoritative: true, providers: fromEditor }
  return { authoritative: false, providers: {} }
}

// A materialized pi-ai profile is stamped with its exact route ID by DSH.
// It already reflects the winning configuration row, including absent credentials.
export function readRegisteredProviderProfile(llm, provider) {
  try {
    const registration = llm?.registration?.(provider)
    const config = registration?.adapter?.config
    return config?.profiles?.()?.get?.(provider)
  } catch {
    return undefined
  }
}

export function isMaterializedProviderProfile(profile, provider) {
  return typeof provider === 'string' && profile?.provider === provider
}

export function providerProfilePair(ctx, provider, llm = ctx?.llm) {
  let registration
  try { registration = llm?.registration?.(provider) } catch { /* unavailable route */ }
  let resolvedProfile
  let profileReader = false
  try {
    const config = registration?.adapter?.config
    profileReader = typeof config?.profiles === 'function'
    resolvedProfile = config?.profiles?.()?.get?.(provider)
  } catch { /* a present but unreadable profile is not legacy authority */ profileReader = true }
  if (typeof resolvedProfile?.provider === 'string' && resolvedProfile.provider !== provider) {
    return { rawProfile: undefined, resolvedProfile: undefined }
  }
  // A registry can expose a legacy adapter without private profile access.
  // Distinguish that case from a withdrawn route and a deliberate bridge denial.
  const registryAvailable = typeof llm?.listProviders === 'function' &&
    typeof llm?.registration === 'function'
  if (isMaterializedProviderProfile(resolvedProfile, provider) ||
      registration?.[Symbol.for('dsh-vision-router.private-transport-denied')] === true ||
      (registryAvailable && (!registration || (profileReader && resolvedProfile === undefined)))) {
    return { rawProfile: undefined, resolvedProfile }
  }
  const rawProfile = legacyPiProfilesState(ctx).providers[provider]
  return { rawProfile, resolvedProfile }
}

// The current adapter registry includes standalone provider rows that may not
// exist in the legacy llm-pi-ai settings dictionary.
export function effectivePiProfilesState(ctx) {
  try {
    const llm = ctx?.llm
    const entries = llm?.listProviders?.()
    if (Array.isArray(entries)) {
      const providers = Object.create(null)
      let legacy
      for (const entry of entries) {
        if (typeof entry?.id !== 'string') continue
        const profile = readRegisteredProviderProfile(llm, entry.id)
        if (isMaterializedProviderProfile(profile, entry.id)) {
          providers[entry.id] = profile
        } else if (profile !== undefined) {
          // Older incomplete profiles may still need the legacy dictionary.
          legacy ??= legacyPiProfilesState(ctx)
          const raw = legacy.providers[entry.id]
          if (raw !== undefined) providers[entry.id] = raw
        }
      }
      if (typeof llm?.registration === 'function') return { authoritative: true, providers }
    }
  } catch {
    // Legacy hosts and incomplete compatibility surfaces use configuration.
  }
  return legacyPiProfilesState(ctx)
}

/** Reject a withdrawn/replaced materialized profile before sending pixels.
 * Legacy profiles may be rebuilt per read: their transport facts, rather
 * than object identity, are the compatibility comparison. */
export function sameChannelTransportAuthority(previous, current, provider) {
  if (!previous?.ok || !current?.ok) return false
  const before = previous.resolvedProfile
  const after = current.resolvedProfile
  if (isMaterializedProviderProfile(before, provider) || isMaterializedProviderProfile(after, provider)) {
    if (before !== after || !isMaterializedProviderProfile(after, provider)) return false
  }
  return ['baseURL', 'api', 'apiKeyEnv'].every(key => previous.transport?.[key] === current.transport?.[key])
}
