// Pure GitHub helpers for the side service (and unit tests).
// Nothing in here touches the network or the token.

// The ONLY URL the GitHub token is ever sent to. Do not parametrize it.
export const GITHUB_GRAPHQL_URL = 'https://api.github.com/graphql'

// GitHub logins: 1-39 chars, alphanumeric or single hyphens, no leading/trailing hyphen.
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/

export function normalizeLogin(value) {
  const login = String(value == null ? '' : value)
    .trim()
    .replace(/^@/, '')
  return LOGIN_RE.test(login) ? login : null
}

export const PROFILE_QUERY = `query($login: String!) {
  user(login: $login) {
    login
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
    }
  }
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

/** Readable message for a failed GraphQL call. Never includes the token. */
export function describeGraphQLFailure(status, body) {
  if (status === 401) return 'Token rejected by GitHub (401). Check the token.'
  if (status === 403) return 'GitHub refused the request (403). Rate limit or token scope.'
  if (body && Array.isArray(body.errors) && body.errors.length) {
    const err = body.errors[0]
    if (err.type === 'NOT_FOUND') return 'GitHub user not found.'
    return 'GitHub: ' + String(err.message || 'error').slice(0, 120)
  }
  if (!(status >= 200 && status < 300)) return 'GitHub HTTP ' + status
  return null
}
