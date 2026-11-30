/**
 * Display name of the built-in DeepSeek auto-vision wrapper.
 *
 * The composer's vision control resolves the wrapper by name: it reads the
 * official provider's display name from the model directory and expects the
 * wrapper group to be called `${sourceName} + 自动识图`. That means the
 * wrapper's own name must follow the official provider's presentation, not a
 * literal. The official row is user-visible and renamed per deployment (for
 * example "DeepSeek API"), so a hard-coded "DeepSeek + 自动识图" makes the
 * control unavailable everywhere the source row is named anything else.
 *
 * Kept as a tiny pure helper so the rule is unit-testable without a Host.
 */
export const WRAPPER_DISPLAY_NAME_FALLBACK = 'DeepSeek + 自动识图'
export const WRAPPER_DISPLAY_NAME_SUFFIX = ' + 自动识图'

export function wrapperDisplayNameFor(sourceName) {
  const name = typeof sourceName === 'string' ? sourceName.trim() : ''
  if (name === '') return WRAPPER_DISPLAY_NAME_FALLBACK
  // A source that already presents as a wrapper name is passed through so the
  // suffix is never doubled when the official provider mirrors a wrapper row.
  if (name.endsWith(WRAPPER_DISPLAY_NAME_SUFFIX)) return name
  return `${name}${WRAPPER_DISPLAY_NAME_SUFFIX}`
}
