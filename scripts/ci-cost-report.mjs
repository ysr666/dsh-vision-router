import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

function rawPages(endpoint) {
  const result = spawnSync('gh', ['api', '--paginate', '--slurp', endpoint], {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 60_000,
  })
  if (result.error || result.status !== 0) throw Error('Unable to read GitHub Actions metadata: ' + endpoint, { cause: result.error })
  const pages = JSON.parse(result.stdout)
  if (!Array.isArray(pages) || !pages.length) throw Error('Incomplete GitHub API response')
  return pages
}

function completeRows(pages, key) {
  const rows = pages.flatMap(page => {
    if (!Array.isArray(page[key])) throw Error('Missing ' + key)
    return page[key]
  })
  if (rows.length !== pages[0].total_count || new Set(rows.map(row => row.id)).size !== rows.length)
    throw Error('Incomplete or duplicate ' + key + ' metadata; retry after runs settle')
  return rows
}

export function summarizeJobs(jobs) {
  let runnerSeconds = 0
  let completed = 0
  let missingTiming = 0
  let skipped = 0
  let prepareSteps = 0
  let unfinished = 0
  const conclusions = {}
  for (const job of jobs) {
    if (job.status !== 'completed') { unfinished++; continue }
    const conclusion = job.conclusion ?? 'unknown'
    conclusions[conclusion] = (conclusions[conclusion] ?? 0) + 1
    if (conclusion === 'skipped') { skipped++; continue }
    completed++
    const start = Date.parse(job.started_at)
    const end = Date.parse(job.completed_at)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) missingTiming++
    else runnerSeconds += (end - start) / 1000
    prepareSteps += (job.steps ?? []).filter(step => step.conclusion === 'success' &&
      /^(?:Materialize Vision Router package artifacts|Build candidate|Build shipping DVR package|Materialize checked DVR artifacts|Build canonical runtime artifacts)$/.test(step.name)).length
  }
  return { jobs: jobs.length, completed, skipped, unfinished, missingTiming, runnerSeconds, prepareSteps, conclusions }
}

function main() {
  const [repo, sha, event = 'pull_request'] = process.argv.slice(2)
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? '') || !/^[a-f0-9]{40}$/.test(sha ?? '') ||
      !['pull_request', 'push', 'workflow_dispatch'].includes(event))
    throw Error('usage: node scripts/ci-cost-report.mjs owner/repo 40-character-sha [event]')
  const root = 'repos/' + repo + '/actions'
  const runs = completeRows(rawPages(root + '/runs?head_sha=' + sha + '&event=' + event + '&per_page=100'), 'workflow_runs')
  if (!runs.length || runs.length > 100 || runs.some(run => run.head_sha !== sha || !Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt)))
    throw Error('Expected bounded runs for exactly one commit')
  const reports = runs.map(run => {
    const jobs = completeRows(rawPages(root + '/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100'), 'jobs')
    return { workflow: run.name, id: run.id, attempt: run.run_attempt, status: run.status, ...summarizeJobs(jobs) }
  })
  const total = {}
  for (const key of ['jobs', 'completed', 'skipped', 'unfinished', 'missingTiming', 'runnerSeconds', 'prepareSteps'])
    total[key] = reports.reduce((sum, row) => sum + row[key], 0)
  console.log(JSON.stringify({ repo, sha, event, complete: reports.every(row => row.status === 'completed' && !row.unfinished && !row.missingTiming), total, reports }, null, 2))
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()
