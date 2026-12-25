import { createHash } from 'node:crypto'

// DSH's public per-record storage-json contract uses a key as a filename.
// Session IDs are opaque Host identities, not necessarily filename segments.
export const ENCODED_SESSION_TABLE = 'encoded_sessions' as const
const UNSAFE_HOST_KEY_CHAR = /[^a-zA-Z0-9_-]/

export function sessionSidecarAddress<LegacyTable extends string>(
  id: string, legacyTable: LegacyTable,
): Readonly<{ table: LegacyTable | typeof ENCODED_SESSION_TABLE; key: string }> {
  // Keep every previously accepted raw key readable, without rewriting it.
  if (id.length > 0 && !UNSAFE_HOST_KEY_CHAR.test(id)) return { table: legacyTable, key: id }
  // Separate table, not a prefix in the old namespace: even a raw ID equal
  // to the digest must never read another Session's projection or permission.
  // UTF-16LE also preserves distinct JS code-unit sequences (unpaired
  // surrogates cannot collapse into the same UTF-8 replacement character).
  return { table: ENCODED_SESSION_TABLE,
    key: createHash('sha256').update(id, 'utf16le').digest('hex') }
}

export class AmbiguousSessionSidecarRecordError extends Error {
  constructor() { super('ambiguous persisted Session sidecar records'); this.name = 'AmbiguousSessionSidecarRecordError' }
}

// Non-JSON Host backends may have accepted raw opaque keys before #1023.
// Prefer a genuinely existing raw row over relocation; once a new encoded
// row exists it belongs only to that table. A duplicate is unknown, not a
// license to pick convenient permission/format or overwrite either row.
export function selectSessionSidecarRecord<T extends { get(key: string): unknown }>(
  id: string, legacyTable: string, openTable: (name: string) => T,
): Readonly<{ handle: T; rowKey: string }> {
  const address = sessionSidecarAddress(id, legacyTable)
  const handle = openTable(address.table)
  if (address.table === legacyTable) return { handle, rowKey: address.key }
  const legacy = openTable(legacyTable)
  const hasLegacy = legacy.get(id) !== undefined
  if (!hasLegacy) return { handle, rowKey: address.key }
  if (handle.get(address.key) !== undefined) throw new AmbiguousSessionSidecarRecordError()
  return { handle: legacy, rowKey: id }
}
