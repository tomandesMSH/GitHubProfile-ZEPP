import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GITHUB_GRAPHQL_URL, compactProfile, describeGraphQLFailure, normalizeLogin } from '../shared/github.js'

function day(date, level, count) {
  return { date, weekday: new Date(date + 'T00:00:00Z').getUTCDay(), contributionLevel: level, contributionCount: count }
}

test('token endpoint is exactly api.github.com/graphql', () => {
  assert.equal(GITHUB_GRAPHQL_URL, 'https://api.github.com/graphql')
})

test('login normalization', () => {
  assert.equal(normalizeLogin(' @octocat '), 'octocat')
  assert.equal(normalizeLogin('a-b-c'), 'a-b-c')
  assert.equal(normalizeLogin('-bad'), null)
  assert.equal(normalizeLogin('bad--name'), null)
  assert.equal(normalizeLogin('x'.repeat(40)), null)
  assert.equal(normalizeLogin(''), null)
})

test('compactProfile pads to Sunday, encodes levels and YTD', () => {
  // 2025-12-30 is a Tuesday.
  const user = {
    login: 'octocat', name: 'The Octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4&s=96',
    followers: { totalCount: 1234 },
    contributionsCollection: { contributionCalendar: { totalContributions: 12, weeks: [
      { contributionDays: [day('2025-12-30', 'FIRST_QUARTILE', 2), day('2025-12-31', 'NONE', 0),
        day('2026-01-01', 'FOURTH_QUARTILE', 7), day('2026-01-02', 'SECOND_QUARTILE', 3)] },
      { contributionDays: [day('2026-01-03', 'NONE', 0), day('2026-01-04', 'THIRD_QUARTILE', 0)] },
    ] } },
  }
  const p = compactProfile(user)
  assert.equal(p.start, '2025-12-28')
  assert.equal(p.levels, 'xx104203')
  assert.equal(p.year, '2026')
  assert.equal(p.ytd, 10)
  assert.equal(p.total, 12)
  assert.equal(p.followers, 1234)
  assert.equal(p.v, 1)
  assert.ok(!('token' in p))
})

test('compactProfile handles empty calendar', () => {
  const p = compactProfile({ login: 'a', name: null, avatarUrl: '', followers: { totalCount: 0 },
    contributionsCollection: { contributionCalendar: { totalContributions: 0, weeks: [] } } })
  assert.equal(p.levels, '')
  assert.equal(p.start, null)
  assert.equal(p.name, '')
})

test('describeGraphQLFailure', () => {
  assert.match(describeGraphQLFailure(401, null), /401/)
  assert.match(describeGraphQLFailure(200, { errors: [{ type: 'NOT_FOUND', message: 'x' }] }), /not found/)
  assert.match(describeGraphQLFailure(502, null), /502/)
  assert.equal(describeGraphQLFailure(200, { data: {} }), null)
})
