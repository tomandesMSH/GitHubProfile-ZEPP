// Pure helpers for the "My repos" feature, shared by the side service, the
// watch pages and the unit tests. Nothing in here touches the network.

import { MAX_REPOS } from './github.js'

export const STAR = '★'

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/
const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/

/**
 * Parse the pinned-repo setting: a JSON array or free text separated by commas,
 * spaces or new lines. Accepts "name", "owner/name", "@owner/name" and
 * "https://github.com/owner/name(.git)". Bare names belong to `login`.
 * Invalid entries are dropped; duplicates removed; at most MAX_REPOS kept.
 */
export function parseRepoList(value, login) {
  let items = []
  if (Array.isArray(value)) items = value
  else if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      items = Array.isArray(parsed) ? parsed : [value]
    } catch (e) {
      items = value.split(/[\s,]+/)
    }
  }
  const out = []
  const seen = {}
  for (const raw of items) {
    const spec = parseRepo(raw, login)
    if (!spec) continue
    const key = (spec.owner + '/' + spec.name).toLowerCase()
    if (seen[key]) continue
    seen[key] = true
    out.push(spec)
    if (out.length >= MAX_REPOS) break
  }
  return out
}

export function parseRepo(raw, login) {
  let text = String(raw == null ? '' : raw).trim()
  text = text.replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/^@/, '').replace(/\.git$/i, '').replace(/\/+$/, '')
  const parts = text.split('/')
  let owner, name
  if (parts.length === 1) {
    owner = login
    name = parts[0]
  } else if (parts.length === 2) {
    owner = parts[0]
    name = parts[1]
  } else return null
  if (!owner || !OWNER_RE.test(owner) || !NAME_RE.test(name) || name === '.' || name === '..') return null
  return { owner, name }
}

/** REST path for the latest Actions run. Only validated names reach the URL. */
export function actionsRunsPath(owner, name) {
  if (!OWNER_RE.test(owner) || !NAME_RE.test(name) || name === '.' || name === '..') return null
  return '/repos/' + owner + '/' + name + '/actions/runs?per_page=1'
}

/**
 * Latest workflow run → watch state:
 * ok (green), fail (red), run / none / unk (grey).
 */
export function runFromResponse(body) {
  const run = body && Array.isArray(body.workflow_runs) ? body.workflow_runs[0] : null
  if (!run) return { id: 0, state: 'none', conclusion: '' }
  if (run.status !== 'completed') return { id: run.id, state: 'run', conclusion: run.status || '' }
  const c = run.conclusion || ''
  const state = c === 'success' ? 'ok' : c === 'failure' || c === 'timed_out' || c === 'startup_failure' ? 'fail' : 'none'
  return { id: run.id, state, conclusion: c }
}

const RUN_LABELS = {
  success: 'Passing',
  failure: 'Failing',
  timed_out: 'Timed out',
  startup_failure: 'Failed to start',
  cancelled: 'Cancelled',
  skipped: 'Skipped',
  neutral: 'Neutral',
  action_required: 'Action required',
  stale: 'Stale',
  queued: 'Queued',
  in_progress: 'Running',
  waiting: 'Waiting',
  pending: 'Pending',
  requested: 'Queued',
}

export function runLabel(state, conclusion) {
  if (state === 'none' && !conclusion) return 'No runs'
  if (state === 'unk') return 'Unknown'
  return RUN_LABELS[conclusion] || (state === 'run' ? 'Running' : 'Unknown')
}

function clip(text, max) {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max - 1) + '…' : t
}

/** GraphQL repository node (+ Actions run) → compact watch payload. */
export function compactRepo(node, run) {
  const r = run || { state: 'unk', conclusion: '' }
  return {
    id: node.nameWithOwner,
    n: node.name,
    o: node.owner ? node.owner.login : node.nameWithOwner.split('/')[0],
    s: node.stargazerCount,
    f: node.forkCount,
    i: node.issues.totalCount,
    p: node.pullRequests.totalCount,
    t: Date.parse(node.pushedAt) || 0,
    r: r.state,
    rc: r.conclusion || '',
    li: ((node.latestIssues && node.latestIssues.nodes) || []).slice(0, 3).map((x) => [x.number, clip(x.title, 70)]),
  }
}

/** Placeholder for a pinned repo GitHub could not resolve (typo, private, deleted). */
export function missingRepo(spec) {
  return { id: spec.owner + '/' + spec.name, n: spec.name, o: spec.owner, missing: true }
}

export function sumStars(nodes) {
  let total = 0
  for (const n of nodes || []) total += (n && n.stargazerCount) || 0
  return total
}

// ---------- change tracking ----------

/** Counts kept on the phone between syncs. */
export function makeSnapshot(login, stars, nodes, runs, now = Date.now()) {
  const repos = {}
  for (const n of nodes) {
    const run = runs[n.nameWithOwner]
    repos[n.nameWithOwner] = {
      i: n.allIssues.totalCount,
      p: n.allPullRequests.totalCount,
      run: run ? run.id : 0,
      rs: run ? run.state : 'unk',
    }
  }
  return { login: String(login).toLowerCase(), t: now, stars, repos }
}

/**
 * What changed since the previous snapshot. Issue/PR counts include closed
 * ones, so closing an issue never hides a new one. A failed build counts once:
 * a new run id that failed, or the same run turning red.
 */
export function diffSnapshots(prev, cur) {
  if (!prev || prev.login !== cur.login || !prev.repos) return { first: true }
  const out = { since: prev.t, stars: cur.stars - prev.stars, issues: 0, prs: 0, failed: [], issueRepos: [] }
  for (const id of Object.keys(cur.repos)) {
    const a = prev.repos[id]
    const b = cur.repos[id]
    if (!a) continue
    const name = id.split('/')[1]
    if (b.i > a.i) {
      out.issues += b.i - a.i
      out.issueRepos.push(name)
    }
    if (b.p > a.p) out.prs += b.p - a.p
    if (b.rs === 'fail' && (b.run !== a.run || a.rs !== 'fail')) out.failed.push(name)
  }
  return out
}

const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')

/** "+3 ★ · 1 new issue · 1 failed build", or '' when nothing changed. */
export function formatChanges(c) {
  if (!c || c.first) return ''
  const parts = []
  if (c.stars) parts.push((c.stars > 0 ? '+' : '') + c.stars + ' ' + STAR)
  if (c.issues) parts.push(plural(c.issues, 'new issue'))
  if (c.prs) parts.push(plural(c.prs, 'new PR'))
  if (c.failed && c.failed.length) parts.push(plural(c.failed.length, 'failed build'))
  return parts.join(' · ')
}

/** Worth a vibration: a new issue or a newly failed build. */
export function isAlert(c) {
  return !!(c && !c.first && (c.issues > 0 || (c.failed && c.failed.length > 0)))
}

/** "just now", "5 min ago", "2 h ago", "3 d ago", "4 mo ago", "2 y ago". */
export function timeAgo(ms, now = Date.now()) {
  if (!ms) return 'never'
  const min = Math.max(0, Math.floor((now - ms) / 60000))
  if (min < 1) return 'just now'
  if (min < 60) return min + ' min ago'
  const h = Math.floor(min / 60)
  if (h < 24) return h + ' h ago'
  const d = Math.floor(h / 24)
  if (d < 30) return d + ' d ago'
  if (d < 365) return Math.floor(d / 30) + ' mo ago'
  return Math.floor(d / 365) + ' y ago'
}

/** Repo names for the settings picker: [{ n, s, fork, arch }], newest push first. */
export function compactChoices(connection) {
  const nodes = (connection && connection.nodes) || []
  return nodes.filter(Boolean).map((r) => ({ n: r.name, s: r.stargazerCount || 0, fork: !!r.isFork, arch: !!r.isArchived }))
}
