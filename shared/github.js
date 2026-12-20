// Pure GitHub helpers for the side service (and unit tests).
// Nothing in here touches the network or the token.

// The token is only ever sent to this origin: GraphQL for the profile and
// repos, REST for the GitHub Actions runs. Do not parametrize these.
export const GITHUB_API_ORIGIN = 'https://api.github.com'
export const GITHUB_GRAPHQL_URL = 'https://api.github.com/graphql'

// GitHub logins: 1-39 chars, alphanumeric or single hyphens, no leading/trailing hyphen.
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/

export function normalizeLogin(value) {
  const login = String(value == null ? '' : value)
    .trim()
    .replace(/^@/, '')
  return LOGIN_RE.test(login) ? login : null
}

export const MAX_REPOS = 10 // pinned repos shown on the watch
export const DEFAULT_REPOS = 5 // most recently pushed, when nothing is pinned

const USER_FIELDS = `    login
    name
    avatarUrl(size: 200)
    followers { totalCount }
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays { date weekday contributionCount contributionLevel }
        }
      }
    }`

// Own, non-fork repos sorted by stars: the first page holds nearly every star.
const STARS_ARGS = 'first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: {field: STARGAZERS, direction: DESC}'
const STARS_FIELDS = '{ pageInfo { hasNextPage endCursor } nodes { stargazerCount } }'

// Your own repos, newest push first: the list the phone settings let you pick from.
export const MAX_CHOICES = 50
const CHOICES_ARGS = 'first: ' + MAX_CHOICES + ', ownerAffiliations: OWNER, orderBy: {field: PUSHED_AT, direction: DESC}'
const CHOICES_FIELDS = '{ nodes { name isFork isArchived stargazerCount } }'

/** Only the repo list, for the "Load my repositories" button in the settings. */
export const REPO_CHOICES_QUERY = `query($login: String!) {
  rateLimit { remaining limit resetAt }
  user(login: $login) { choices: repositories(${CHOICES_ARGS}) ${CHOICES_FIELDS} }
}`

const REPO_FIELDS = `fragment RepoFields on Repository {
  name
  nameWithOwner
  owner { login }
  stargazerCount
  forkCount
  pushedAt
  issues(states: OPEN) { totalCount }
  allIssues: issues { totalCount }
  pullRequests(states: OPEN) { totalCount }
  allPullRequests: pullRequests { totalCount }
  latestIssues: issues(states: OPEN, first: 3, orderBy: {field: CREATED_AT, direction: DESC}) { nodes { number title } }
}`

/**
 * One request for everything: profile, contribution calendar, total stars,
 * and either the pinned repos (aliases p0..p9) or the most recently pushed ones.
 * specs: [{ owner, name }] from parseRepoList.
 */
export function buildProfileQuery(login, specs) {
  const pinned = (specs || []).slice(0, MAX_REPOS)
  const vars = ['$login: String!']
  const variables = { login }
  const aliases = pinned.map((spec, i) => {
    vars.push('$o' + i + ': String!', '$n' + i + ': String!')
    variables['o' + i] = spec.owner
    variables['n' + i] = spec.name
    return '  p' + i + ': repository(owner: $o' + i + ', name: $n' + i + ') { ...RepoFields }\n'
  })
  const recent = pinned.length
    ? ''
    : '    recent: repositories(first: ' + DEFAULT_REPOS + ', ownerAffiliations: OWNER, orderBy: {field: PUSHED_AT, direction: DESC}) { nodes { ...RepoFields } }\n'
  const query =
    'query(' + vars.join(', ') + ') {\n' +
    '  rateLimit { remaining limit resetAt }\n' +
    '  user(login: $login) {\n' + USER_FIELDS + '\n' +
    '    stars: repositories(' + STARS_ARGS + ') ' + STARS_FIELDS + '\n' +
    '    choices: repositories(' + CHOICES_ARGS + ') ' + CHOICES_FIELDS + '\n' +
    recent +
    '  }\n' +
    aliases.join('') +
    '}\n' + REPO_FIELDS
  return { query, variables }
}

/** Next page of stars, only needed for accounts with more than 100 starred repos. */
export const STARS_PAGE_QUERY = `query($login: String!, $after: String!) {
  rateLimit { remaining limit resetAt }
  user(login: $login) { stars: repositories(${STARS_ARGS}, after: $after) ${STARS_FIELDS} }
}`

const LEVEL_DIGIT = {
  NONE: '0',
  FIRST_QUARTILE: '1',
  SECOND_QUARTILE: '2',
  THIRD_QUARTILE: '3',
  FOURTH_QUARTILE: '4',
}

const DAY_MS = 24 * 60 * 60 * 1000

export function parseDate(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

export function formatDate(ms) {
  const d = new Date(ms)
  const pad = (n) => (n < 10 ? '0' + n : '' + n)
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate())
}

/**
 * Turn the GraphQL `user` object into the compact payload sent to the watch.
 *
 * levels: one char per day starting on a Sunday (`start`), '0'-'4' for the
 * GitHub contribution level, 'x' for padding before the first day. Days after
 * the last day are simply absent. 53 weeks fit in ~371 bytes.
 */
export function compactProfile(user) {
  const cal = user.contributionsCollection.contributionCalendar
  const days = []
  for (const week of cal.weeks) for (const day of week.contributionDays) days.push(day)
  days.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))

  let levels = ''
  let start = null
  let ytd = 0
  let year = null

  if (days.length) {
    const firstMs = parseDate(days[0].date)
    const firstWeekday = new Date(firstMs).getUTCDay()
    start = formatDate(firstMs - firstWeekday * DAY_MS)
    levels = 'x'.repeat(firstWeekday)

    // Index by date so gaps (should not happen) stay aligned with the calendar.
    const startMs = parseDate(start)
    const chars = levels.split('')
    for (const day of days) {
      const idx = Math.round((parseDate(day.date) - startMs) / DAY_MS)
      while (chars.length < idx) chars.push('x')
      chars[idx] = LEVEL_DIGIT[day.contributionLevel] || (day.contributionCount > 0 ? '1' : '0')
    }
    levels = chars.join('')

    year = days[days.length - 1].date.slice(0, 4)
    for (const day of days) if (day.date.slice(0, 4) === year) ytd += day.contributionCount
  }

  return {
    v: 1,
    login: user.login,
    name: user.name || '',
    avatarUrl: user.avatarUrl,
    followers: user.followers.totalCount,
    total: cal.totalContributions,
    ytd,
    year,
    start,
    levels,
  }
}

/** Case-insensitive header lookup; Zepp's fetch may return a plain object or a Headers-like one. */
export function getHeader(headers, name) {
  if (!headers) return null
  if (typeof headers.get === 'function') return headers.get(name)
  const want = name.toLowerCase()
  for (const key of Object.keys(headers)) if (key.toLowerCase() === want) return String(headers[key])
  return null
}

export function clockLabel(ms) {
  const d = new Date(ms)
  const pad = (n) => (n < 10 ? '0' + n : '' + n)
  return pad(d.getHours()) + ':' + pad(d.getMinutes())
}

/**
 * Detect a GitHub rate limit (primary or secondary) from any response.
 * Returns null, or { until (ms or null), message }.
 */
export function rateLimitFailure(status, body, headers, now = Date.now()) {
  const remaining = getHeader(headers, 'x-ratelimit-remaining')
  const retryAfter = Number(getHeader(headers, 'retry-after')) || 0
  const reset = Number(getHeader(headers, 'x-ratelimit-reset')) || 0
  const errors = body && Array.isArray(body.errors) ? body.errors : []
  const text = body && typeof body.message === 'string' ? body.message : ''
  const limited =
    status === 429 ||
    errors.some((e) => e && e.type === 'RATE_LIMITED') ||
    (status === 403 && (remaining === '0' || retryAfter > 0 || /rate limit/i.test(text)))
  if (!limited) return null
  const until = retryAfter > 0 ? now + retryAfter * 1000 : reset > 0 ? reset * 1000 : null
  return {
    until,
    message: 'GitHub rate limit reached. ' + (until ? 'Try again after ' + clockLabel(until) + '.' : 'Try again later.'),
  }
}

// Errors on the pinned-repo aliases (p0..p9) only mean that repo is missing;
// the rest of the response is still good.
function fatalErrors(body) {
  const errors = body && Array.isArray(body.errors) ? body.errors : []
  return errors.filter((e) => !(e && Array.isArray(e.path) && /^p\d+$/.test(String(e.path[0]))))
}

/** Readable message for a failed GraphQL call. Never includes the token. */
export function describeGraphQLFailure(status, body, headers) {
  const limited = rateLimitFailure(status, body, headers)
  if (limited) return limited.message
  if (status === 401) return 'Token rejected by GitHub (401). Check the token.'
  if (status === 403) return 'GitHub refused the request (403). Check the token.'
  const errors = fatalErrors(body)
  if (errors.length) {
    const err = errors[0]
    if (err.type === 'NOT_FOUND') return 'GitHub user not found.'
    return 'GitHub: ' + String(err.message || 'error').slice(0, 120)
  }
  if (!(status >= 200 && status < 300)) return 'GitHub HTTP ' + status
  return null
}
