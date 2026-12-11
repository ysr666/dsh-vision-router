// CI-only Host observation. This is not a shipped diagnostic or admission authority.
const UNKNOWN = 'unknown'

function serviceOf(ctx, name) {
  if (!ctx || (typeof ctx !== 'object' && typeof ctx !== 'function')) return undefined
  if (typeof ctx.get !== 'function') return undefined
  try {
    const service = ctx.get(name)
    return service === undefined || service === null ? undefined : service
  } catch {
    // Capability diagnostics are advisory and must not break plugin startup.
    return undefined
  }
}

function hasFunction(value, name) {
  try {
    return !!value && typeof value[name] === 'function'
  } catch {
    return false
  }
}

/**
 * Return a side-effect-free capability snapshot of the mounted DSH Host.
 *
 * The probe deliberately never registers adapters, tools, jobs, settings or
 * client surfaces just to learn whether a feature exists. If a capability
 * cannot be proven from a stable readable seam, it is reported as `unknown`
 * rather than inferred from a DSH version string.
 */
export function inspectDshHostCapabilities(ctx) {
  const attachments = serviceOf(ctx, 'attachments')
  const llm = serviceOf(ctx, 'llm')
  const jobs = serviceOf(ctx, 'jobs')
  const settings = serviceOf(ctx, 'settings')
  const configEditor = serviceOf(ctx, 'configEditor')
  const tools = serviceOf(ctx, 'tools')

  let maxImageDimension = false
  try {
    const value = attachments?.imageLimits?.maxImageDimension
    maxImageDimension = Number.isFinite(Number(value)) && Number(value) > 0
  } catch {
    maxImageDimension = false
  }

  const adapterRegistration = hasFunction(llm, 'registerAdapter')
  const prepareCall = hasFunction(llm, 'prepareCall')
  const toolRegistration = hasFunction(tools, 'register') || hasFunction(tools, 'registerTool')
  const toolExecution = hasFunction(tools, 'call') || hasFunction(tools, 'execute') || hasFunction(tools, 'invoke')
  const settingsLiveNamespace = hasFunction(settings, 'register')
    || (hasFunction(settings, 'describe')
      && hasFunction(configEditor, 'configuration')
      && hasFunction(configEditor, 'edit'))

  return Object.freeze({
    batchAttachments: hasFunction(attachments, 'saveImages'),
    maxImageDimension,
    adapterRegistration,
    // replace() lives on the handle returned by registerAdapter(). A read-only
    // probe cannot prove the handle shape without mutating Host topology, so
    // an observable registration seam means "unknown", not "no".
    registrationReplace: adapterRegistration ? UNKNOWN : false,
    jobs: jobs === undefined ? false : true,
    // No stable read-only client-surface capability flag exists across the
    // supported Host window yet.
    surfaceReplacement: UNKNOWN,
    // Older Hosts expose SettingsProvider.register() directly. DSH 0.1.7's
    // reviewed replacement is SettingsForms.describe() plus ConfigEditor
    // configuration()/edit(), which DVR adapts into the same live namespace.
    // Probe only readable method presence; never manufacture a registration or write.
    settingsLiveNamespace,
    // Browser exposure is a presentation capability and is not safely implied
    // by the Host settings service alone.
    settingsWebExposure: UNKNOWN,
    prepareCall,
    toolRegistration,
    toolExecution,
  })
}
