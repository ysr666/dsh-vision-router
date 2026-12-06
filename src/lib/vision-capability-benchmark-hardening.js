import { randomBytes } from 'node:crypto'

const PROOF_PREFIX = 'VR-CODE:'
const PROOF_JSON_KEY = '_vr_code'
// A standalone proof may use localized punctuation or Markdown emphasis.
// The random challenge itself still must match exactly; no fuzzy OCR or guessing.
const PROOF_LINE_RE = /^\s*VR\s*[-‐‑–—]\s*CODE\s*[:：]\s*([A-Z0-9-]{6,32})\s*$/i
const PROOF_PREFIX_LOOSE_RE = /\bVR\s*[-‐‑–—]?\s*CODE\b/i
const PROOF_LIKE_LINE_RE = /^\s*VR\s*[-‐‑–—]?\s*CODE\s*[:：]\s*[A-Z0-9-]{6,32}\s*$/i

function proofError(message = 'benchmark visual proof missing', diagnostic) {
  const suffix = diagnostic
    ? ` [vr-proof responseEmpty=${diagnostic.responseEmpty ? 1 : 0} prefixSeen=${diagnostic.prefixSeen ? 1 : 0} expectedCodeSeen=${diagnostic.expectedCodeSeen ? 1 : 0} proofLikeLineSeen=${diagnostic.proofLikeLineSeen ? 1 : 0}]`
    : ''
  const error = new Error(`${message}${suffix}`)
  error.code = 'CAPABILITY_BENCHMARK_VISUAL_PROOF_FAILED'
  error.benchmarkClass = 'visual-proof'
  if (diagnostic) error.proofDiagnostic = Object.freeze({ ...diagnostic })
  return error
}

function scoredFixture(fixture) {
  return !!fixture?.expected && typeof fixture.expected === 'object' && !Array.isArray(fixture.expected)
}

function jsonOnlyFixture(fixture) {
  return /\bonly\s+json\b/i.test(String(fixture?.prompt ?? ''))
}

function proofFailureDiagnostic(output, expectedChallenge) {
  const text = String(output ?? '')
  const expected = String(expectedChallenge ?? '').trim().toUpperCase()
  const normalized = text.replace(/\r\n?/g, '\n')
  return {
    responseEmpty: normalized.trim() === '',
    prefixSeen: PROOF_PREFIX_LOOSE_RE.test(normalized) || normalized.includes(`"${PROOF_JSON_KEY}"`),
    expectedCodeSeen: expected !== '' && normalized.toUpperCase().includes(expected),
    proofLikeLineSeen: normalized.split('\n').some((line) => PROOF_LIKE_LINE_RE.test(line)),
  }
}

function parseJsonObject(text) {
  const trimmed = String(text ?? '').trim()
  const candidates = [trimmed]
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  if (fenced) candidates.push(fenced[1].trim())
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {}
  }
  return undefined
}

function verifyAndStripJsonProof(output, expected) {
  const parsed = parseJsonObject(output)
  if (!parsed || typeof parsed[PROOF_JSON_KEY] !== 'string') return undefined
  if (parsed[PROOF_JSON_KEY].trim().toUpperCase() !== expected) return undefined
  const body = { ...parsed }
  delete body[PROOF_JSON_KEY]
  return JSON.stringify(body)
}

export function createBenchmarkVisualChallenge() {
  return randomBytes(6).toString('hex').toUpperCase()
}

// The quick check proves pixels reached the exact model; it is not an OCR score.
export function exactImageCheckFixture() {
  return { id: 'exact-image-check-v1', intent: 'ocr', proofOnly: true }
}

export function hardenCapabilityBenchmarkFixture(fixture, challenge = createBenchmarkVisualChallenge()) {
  // The exact invoker is also exercised directly by low-level transport tests.
  // Visual proof is an evidence-integrity requirement for scored capability
  // fixtures, not a generic requirement for every exact transport call.
  if (!scoredFixture(fixture) && fixture?.proofOnly !== true) return { ...fixture }

  const code = String(challenge || '').trim().toUpperCase()
  if (!/^[A-Z0-9-]{6,32}$/.test(code)) throw new TypeError('invalid benchmark visual challenge')
  if (fixture?.proofOnly === true) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="768" height="384" viewBox="0 0 768 384"><rect width="768" height="384" fill="#fff"/><text x="384" y="192" text-anchor="middle" dominant-baseline="middle" font-family="monospace" font-size="${Math.min(64, Math.floor(1080 / code.length))}" font-weight="700" fill="#111">${code}</text></svg>`
    return { ...fixture, svg, prompt: 'Read the code shown in the image. Reply with only that code. Do not guess.', visualProofChallenge: code, visualProofMode: 'code-only' }
  }
  const svg = String(fixture?.svg ?? '')
  const overlay = [
    '<g data-vision-router-proof="1">',
    '<rect x="442" y="8" width="314" height="42" rx="7" fill="#111" opacity="0.92"/>',
    `<text x="456" y="36" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="18" fill="#fff">${PROOF_PREFIX}${code}</text>`,
    '</g>',
  ].join('')
  const hardenedSvg = svg.includes('</svg>') ? svg.replace('</svg>', `${overlay}</svg>`) : `${svg}${overlay}`
  const jsonProof = jsonOnlyFixture(fixture)
  const proofInstruction = jsonProof
    ? [
        'A small dark badge in the image contains benchmark verification metadata.',
        'The badge is not part of the task content: ignore it when extracting or scoring the requested document/UI data.',
        `Keep the response valid JSON only, but add one extra top-level string key named "${PROOF_JSON_KEY}" whose value is the code copied from the image badge after ${PROOF_PREFIX}.`,
        'Do not guess or infer that code from this instruction.',
      ].join(' ')
    : [
        'A small dark badge in the image contains benchmark verification metadata.',
        'The badge is not part of the task content: ignore it when following any transcription order, all-visible-text, answer-only, or no-prose requirement above.',
        `The sole exception to those output-format constraints is one final line exactly in the form ${PROOF_PREFIX}<code>, copying the code from the image.`,
        'Do not place the badge in the requested answer body, and do not guess or infer the code from this instruction.',
      ].join(' ')
  return {
    ...fixture,
    svg: hardenedSvg,
    prompt: `${String(fixture?.prompt ?? '').trim()}\n\n${proofInstruction}`.trim(),
    visualProofChallenge: code,
    visualProofMode: jsonProof ? 'json-field' : 'line',
  }
}

export function verifyAndStripBenchmarkVisualProof(output, expectedChallenge, mode) {
  const expected = String(expectedChallenge ?? '').trim().toUpperCase()
  if (expected === '') return String(output ?? '')
  if (mode === 'code-only') {
    let answer = String(output ?? '').trim()
    const fence = answer.match(/^```(?:[a-z]+)?\s*\n([\s\S]*?)\n```$/i)
    if (fence) answer = fence[1].trim()
    for (const delimiter of ['**', '__', '`']) {
      if (answer.startsWith(delimiter) && answer.endsWith(delimiter) && answer.length > delimiter.length * 2) answer = answer.slice(delimiter.length, -delimiter.length).trim()
    }
    if (answer.toUpperCase() === expected || answer.match(PROOF_LINE_RE)?.[1]?.toUpperCase() === expected) return ''
    throw proofError('the exact model did not return the code shown in the generated image', proofFailureDiagnostic(output, expected))
  }
  const jsonBody = verifyAndStripJsonProof(output, expected)
  if (jsonBody !== undefined) return jsonBody
  const text = String(output ?? '')
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let verified = false
  const body = []
  for (const line of lines) {
    let proofLine = line.trim()
    // Strip only balanced whole-line formatting, not surrounding prose.
    for (const delimiter of ['**', '__', '`']) {
      if (proofLine.startsWith(delimiter) && proofLine.endsWith(delimiter) && proofLine.length > delimiter.length * 2) {
        proofLine = proofLine.slice(delimiter.length, -delimiter.length).trim()
      }
    }
    const match = proofLine.match(PROOF_LINE_RE)
    if (match && match[1].toUpperCase() === expected) {
      verified = true
      continue
    }
    body.push(line)
  }
  if (!verified) {
    throw proofError(
      'benchmark response did not prove that the generated image was actually inspected',
      proofFailureDiagnostic(text, expected),
    )
  }
  return body.join('\n').replace(/\s+$/, '')
}

export async function withHardDeadline(promiseLike, timeoutMs, message = 'capability benchmark timed out') {
  const ms = Math.max(1, Number(timeoutMs) || 1)
  let timer
  try {
    return await Promise.race([
      Promise.resolve(promiseLike),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error(message)
          error.name = 'TimeoutError'
          error.code = 'CAPABILITY_BENCHMARK_TIMEOUT'
          reject(error)
        }, ms)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
