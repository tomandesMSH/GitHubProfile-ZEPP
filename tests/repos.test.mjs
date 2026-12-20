import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  GITHUB_API_ORIGIN,
  buildProfileQuery,
  describeGraphQLFailure,
  getHeader,
  rateLimitFailure,
} from '../shared/github.js'
import {
  actionsRunsPath,
  compactChoices,
  compactRepo,
  diffSnapshots,
  formatChanges,
  isAlert,
  makeSnapshot,
  parseRepoList,
  runFromResponse,
  runLabel,
  sumStars,
  timeAgo,
} from '../shared/repos.js'

function node(nameWithOwner, o = {}) {
  const [owner, name] = nameWithOwner.split('/')
  return {
    name, nameWithOwner, owner: { login: owner },
    stargazerCount: o.stars ?? 3, forkCount: 1, pushedAt: '2026-12-20T02:00:00Z',
    issues: { totalCount: o.open ?? 2 }, allIssues: { totalCount: o.all ?? 5 },
    pullRequests: { totalCount: 1 }, allPullRequests: { totalCount: o.prs ?? 4 },
    latestIssues: { nodes: [{ number: 9, title: '  Crash   on start ' }, { number: 8, title: 'x'.repeat(100) }] },
  }
}

test('API origin is api.github.com', () => {
  assert.equal(GITHUB_API_ORIGIN, 'https://api.github.com')
})

test('parseRepoList accepts names, owner/name and URLs', () => {
  const list = parseRepoList('["app", "octo/lib", "https://github.com/a-b/c.d.git", "bad name", "app", "x/y/z"]', 'me')
  assert.deepEqual(list, [
    { owner: 'me', name: 'app' },
    { owner: 'octo', name: 'lib' },
    { owner: 'a-b', name: 'c.d' },
  ])
  assert.deepEqual(parseRepoList('one, two\nthree', 'me').map((r) => r.name), ['one', 'two', 'three'])
  assert.deepEqual(parseRepoList(null, 'me'), [])
  assert.equal(parseRepoList(JSON.stringify(Array.from({ length: 15 }, (_, i) => 'r' + i)), 'me').length, 10)
  assert.deepEqual(parseRepoList('["..", "-bad/x"]', 'me'), [])
})

test('buildProfileQuery: recent repos by default, aliases when pinned', () => {
  const recent = buildProfileQuery('me', [])
  assert.match(recent.query, /recent: repositories\(first: 5/)
  assert.match(recent.query, /rateLimit/)
  assert.match(recent.query, /choices: repositories\(first: 50/)
  assert.deepEqual(recent.variables, { login: 'me' })

  const pinned = buildProfileQuery('me', [{ owner: 'me', name: 'a' }, { owner: 'o', name: 'b' }])
  assert.doesNotMatch(pinned.query, /recent:/)
  assert.match(pinned.query, /p1: repository\(owner: \$o1, name: \$n1\)/)
  assert.deepEqual(pinned.variables, { login: 'me', o0: 'me', n0: 'a', o1: 'o', n1: 'b' })
  // Names travel as variables, never spliced into the query text.
  assert.doesNotMatch(pinned.query, /"o"|"b"/)
})

test('actionsRunsPath only builds safe paths', () => {
  assert.equal(actionsRunsPath('me', 'my.repo'), '/repos/me/my.repo/actions/runs?per_page=1')
  assert.equal(actionsRunsPath('me', '..'), null)
  assert.equal(actionsRunsPath('me/x', 'a'), null)
  assert.equal(actionsRunsPath('me', 'a?b'), null)
})

test('runFromResponse maps conclusions to dot states', () => {
  const run = (status, conclusion) => ({ workflow_runs: [{ id: 7, status, conclusion }] })
  assert.equal(runFromResponse(run('completed', 'success')).state, 'ok')
  assert.equal(runFromResponse(run('completed', 'failure')).state, 'fail')
  assert.equal(runFromResponse(run('completed', 'timed_out')).state, 'fail')
  assert.equal(runFromResponse(run('completed', 'cancelled')).state, 'none')
  assert.equal(runFromResponse(run('in_progress', null)).state, 'run')
  assert.deepEqual(runFromResponse({ workflow_runs: [] }), { id: 0, state: 'none', conclusion: '' })
  assert.equal(runLabel('none', ''), 'No runs')
  assert.equal(runLabel('fail', 'failure'), 'Failing')
  assert.equal(runLabel('run', 'in_progress'), 'Running')
})

test('compactRepo keeps the watch payload small', () => {
  const r = compactRepo(node('me/app'), { id: 1, state: 'ok', conclusion: 'success' })
  assert.equal(r.id, 'me/app')
  assert.equal(r.i, 2)
  assert.equal(r.p, 1)
  assert.equal(r.r, 'ok')
  assert.equal(r.li[0][1], 'Crash on start')
  assert.equal(r.li[1][1].length, 70)
  // 10 repos with long titles stay well under a few KB.
  const all = Array.from({ length: 10 }, (_, i) => compactRepo(node('someone-long-name/repository-number-' + i)))
  assert.ok(JSON.stringify(all).length < 4000)
})

test('sumStars', () => {
  assert.equal(sumStars([{ stargazerCount: 3 }, { stargazerCount: 0 }, null, { stargazerCount: 4 }]), 7)
})

test('diffSnapshots: stars, new issues, new PRs, failed builds', () => {
  const runs = (state, id) => ({ 'me/a': { id, state }, 'me/b': { id: 1, state: 'ok' } })
  const prev = makeSnapshot('Me', 10, [node('me/a', { all: 5, prs: 4 }), node('me/b')], runs('ok', 1), 1000)
  assert.deepEqual(diffSnapshots(null, prev), { first: true })

  const cur = makeSnapshot('me', 13, [node('me/a', { all: 6, prs: 6 }), node('me/b'), node('me/new', { all: 9 })], runs('fail', 2), 2000)
  const d = diffSnapshots(prev, cur)
  assert.equal(d.since, 1000)
  assert.equal(d.stars, 3)
  assert.equal(d.issues, 1) // the new repo is not counted
  assert.equal(d.prs, 2)
  assert.deepEqual(d.failed, ['a'])
  assert.equal(formatChanges(d), '+3 ★ · 1 new issue · 2 new PRs · 1 failed build')
  assert.ok(isAlert(d))

  // The same failed run does not alert twice.
  const again = diffSnapshots(cur, makeSnapshot('me', 13, [node('me/a', { all: 6, prs: 6 })], runs('fail', 2), 3000))
  assert.deepEqual(again.failed, [])
  assert.equal(formatChanges(again), '')
  assert.ok(!isAlert(again))

  // Closing issues never counts as "new"; star loss shows as negative.
  const fewer = diffSnapshots(prev, makeSnapshot('me', 9, [node('me/a', { all: 5, open: 0 })], runs('ok', 1), 3000))
  assert.equal(formatChanges(fewer), '-1 ★')
  assert.ok(!isAlert(fewer))

  // A different account starts over.
  assert.deepEqual(diffSnapshots(prev, makeSnapshot('other', 1, [], {}, 3000)), { first: true })
})

test('timeAgo', () => {
  const now = Date.UTC(2026, 11, 20, 12)
  assert.equal(timeAgo(now - 20e3, now), 'just now')
  assert.equal(timeAgo(now - 5 * 60e3, now), '5 min ago')
  assert.equal(timeAgo(now - 2 * 3600e3, now), '2 h ago')
  assert.equal(timeAgo(now - 3 * 86400e3, now), '3 d ago')
  assert.equal(timeAgo(now - 70 * 86400e3, now), '2 mo ago')
  assert.equal(timeAgo(now - 800 * 86400e3, now), '2 y ago')
  assert.equal(timeAgo(0, now), 'never')
})

test('rate limits are recognised in every form', () => {
  const now = Date.UTC(2026, 11, 20, 12)
  assert.equal(rateLimitFailure(200, { data: {} }, {}, now), null)
  assert.equal(rateLimitFailure(403, { message: 'Resource not accessible' }, { 'x-ratelimit-remaining': '12' }, now), null)

  const primary = rateLimitFailure(403, { message: 'API rate limit exceeded' }, { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(now / 1000 + 600) }, now)
  assert.equal(primary.until, now + 600e3)
  assert.match(primary.message, /rate limit reached\. Try again after \d\d:\d\d\./)

  const secondary = rateLimitFailure(429, {}, { 'retry-after': '60' }, now)
  assert.equal(secondary.until, now + 60e3)

  const graphql = rateLimitFailure(200, { errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }, {}, now)
  assert.match(graphql.message, /Try again later/)
  assert.match(describeGraphQLFailure(200, { errors: [{ type: 'RATE_LIMITED' }] }, {}), /rate limit/)
})

test('describeGraphQLFailure ignores missing pinned repos', () => {
  const body = { data: { user: {}, p0: null }, errors: [{ type: 'NOT_FOUND', path: ['p0'], message: 'Could not resolve' }] }
  assert.equal(describeGraphQLFailure(200, body, {}), null)
  assert.match(describeGraphQLFailure(200, { errors: [{ type: 'NOT_FOUND', path: ['user'] }] }, {}), /user not found/)
})

test('getHeader is case-insensitive and supports Headers-like objects', () => {
  assert.equal(getHeader({ ETag: 'W/"1"' }, 'etag'), 'W/"1"')
  assert.equal(getHeader({ get: (n) => (n === 'etag' ? 'x' : null) }, 'etag'), 'x')
  assert.equal(getHeader(null, 'etag'), null)
})

test('compactChoices keeps name, stars and flags', () => {
  const list = compactChoices({ nodes: [{ name: 'a', stargazerCount: 3, isFork: false, isArchived: true }, null, { name: 'b', isFork: true }] })
  assert.deepEqual(list, [{ n: 'a', s: 3, fork: false, arch: true }, { n: 'b', s: 0, fork: true, arch: false }])
  assert.deepEqual(compactChoices(null), [])
})
