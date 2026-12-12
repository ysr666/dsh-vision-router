// Open once, validate the opened object, and bound the actual read. Never
// check a pathname's size and then reopen it to consume potentially different bytes.
import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'

export async function readBoundedRegularFile(path, maxBytes, { rejectSymlink = false } = {}) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new TypeError('invalid file size bound')
  // O_NONBLOCK avoids hanging on a FIFO before fstat on supported platforms.
  // Windows has no portable O_NOFOLLOW: retain a best-effort leaf symlink
  // check there; callers still consume only the validated open handle.
  const noFollow = rejectSymlink ? (constants.O_NOFOLLOW ?? 0) : 0
  if (rejectSymlink && !noFollow && !(await lstat(path)).isFile()) throw new TypeError('unexpected non-regular file')
  const handle = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | noFollow)
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > maxBytes) throw new TypeError('file is not regular or exceeds size bound')
    const chunks = []
    let length = 0
    while (true) {
      const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, maxBytes - length + 1))
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)
      if (bytesRead === 0) break
      length += bytesRead
      if (length > maxBytes) throw new TypeError('file exceeds size bound')
      chunks.push(buffer.subarray(0, bytesRead))
    }
    return Buffer.concat(chunks, length)
  } finally {
    await handle.close()
  }
}
