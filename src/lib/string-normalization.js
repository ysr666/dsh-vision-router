/**
 * Remove a trailing run of `/` without a backtracking regular expression.
 *
 * Several endpoint builders accept configured/library-provided base URLs.
 * Scanning backward once keeps normalization O(n) even for hostile strings
 * such as a very long slash run followed by a non-slash character.
 */
export function stripTrailingSlashes(value) {
  const text = String(value ?? '')
  let end = text.length
  while (end > 0 && text.charCodeAt(end - 1) === 47) end -= 1
  return end === text.length ? text : text.slice(0, end)
}

export function isAttachmentIdInput(input) {
  return (
    typeof input === 'string' && /^[a-z0-9]+:[0-9a-f]{32,}$/i.test(input.trim())
  )
}

/** Cap an image description in UTF-16 units without splitting a Unicode scalar. */
export function imageDescriptionPrefix(text, maxUnits) {
  if (text.length <= maxUnits) return text
  // codePointAt sees both halves only when the boundary cuts a surrogate pair.
  const end = text.codePointAt(maxUnits - 1) > 0xffff ? maxUnits - 1 : maxUnits
  return text.slice(0, end)
}
