/**
 * Display name of the built-in DeepSeek auto-vision wrapper.
 *
 * Presentation follows the official provider label. The old-client resolver
 * uses the same normalization only when live route ownership is unavailable.
 *
 * Kept as a tiny pure helper so the rule is unit-testable without a Host.
 */
export const WRAPPER_DISPLAY_NAME_FALLBACK = 'DeepSeek + 自动识图'
export const WRAPPER_DISPLAY_NAME_SUFFIX = ' + 自动识图'

export function wrapperDisplayNameFor(sourceName) {
  // Self-contained for the generated browser presentation chunk.
  const suffix = ' + 自动识图'
  const name = typeof sourceName === 'string' ? sourceName.trim() : ''
  if (name === '') return 'DeepSeek + 自动识图'
  // A source that already presents as a wrapper name is passed through so the
  // suffix is never doubled when the official provider mirrors a wrapper row.
  if (name.endsWith(suffix)) return name
  return `${name}${suffix}`
}
