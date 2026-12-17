// Host whole-turn request controls for the vision-http route. The private
// vision subcalls still own their distinct prompts and budgets.

export function visionHttpSystemMessage(system) {
  if (typeof system !== 'string' || system === '') return undefined
  return { role: 'system', content: [{ type: 'text', text: system }] }
}

export function resolveVisionHttpMaxTokens(providerMaxTokens, requestedMaxTokens) {
  const providerLimit = providerMaxTokens ?? 4096
  const valid = (value) => Number.isSafeInteger(value) && value > 0
  if (!valid(providerLimit)) return undefined
  if (requestedMaxTokens === undefined) return providerLimit
  if (!valid(requestedMaxTokens)) return undefined
  return Math.min(providerLimit, requestedMaxTokens)
}
