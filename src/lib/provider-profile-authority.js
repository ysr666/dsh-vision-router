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
  const resolvedProfile = readRegisteredProviderProfile(llm, provider)
  const rawProfile = isMaterializedProviderProfile(resolvedProfile, provider)
    ? undefined
    : legacyPiProfilesState(ctx).providers[provider]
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
      let materialized = false
      for (const entry of entries) {
        if (typeof entry?.id !== 'string') continue
        const profile = readRegisteredProviderProfile(llm, entry.id)
        if (!isMaterializedProviderProfile(profile, entry.id)) continue
        materialized = true
        providers[entry.id] = profile
      }
      if (materialized || entries.length === 0) return { authoritative: true, providers }
    }
  } catch {
    // Legacy hosts and incomplete compatibility surfaces use configuration.
  }
  return legacyPiProfilesState(ctx)
}
