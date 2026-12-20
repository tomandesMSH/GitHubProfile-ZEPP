import { BaseSideService } from '@zeppos/zml/base-side'
import {
  GITHUB_GRAPHQL_URL,
  PROFILE_QUERY,
  compactProfile,
  describeGraphQLFailure,
  normalizeLogin,
} from '../shared/github'

const KEY_USERNAME = 'username'
const KEY_TOKEN = 'token'
const KEY_STATUS = 'status' // JSON { ok, text, time }

function parseBody(body) {
  if (typeof body !== 'string') return body
  try {
    return JSON.parse(body)
  } catch (e) {
    return null
  }
}

function timeLabel() {
  const d = new Date()
  const pad = (n) => (n < 10 ? '0' + n : '' + n)
  return pad(d.getHours()) + ':' + pad(d.getMinutes())
}

function errText(err) {
  return (err && err.message) || String(err)
}

AppSideService(
  BaseSideService({
    onRequest(req, reply) {
      // Only answer our own methods; ZML's built-in plugins handle theirs.
      if (req.method === 'github.profile') {
        this.getProfile().then(
          (data) => reply(null, { ok: true, data }),
          (err) => {
            this.setStatus(false, errText(err))
            reply(null, { ok: false, error: errText(err) })
          },
        )
      }
    },

    setStatus(ok, text) {
      this.settings.setItem(KEY_STATUS, JSON.stringify({ ok, text, time: timeLabel() }))
    },

    // The single place where the token is attached to a request, and the URL
    // is a constant: the token can only ever go to api.github.com.
    async githubGraphQL(token, query, variables) {
      const res = await this.fetch({
        url: GITHUB_GRAPHQL_URL,
        method: 'POST',
        headers: {
          Authorization: 'bearer ' + token,
          'Content-Type': 'application/json',
          'User-Agent': 'zepp-github-profile',
        },
        body: JSON.stringify({ query, variables }),
        timeout: 20000,
      })
      const body = parseBody(res.body)
      const failure = describeGraphQLFailure(res.status, body)
      if (failure) throw new Error(failure)
      if (!body || !body.data) throw new Error('Empty response from GitHub')
      return body.data
    },

    async getProfile() {
      const login = normalizeLogin(this.settings.getItem(KEY_USERNAME))
      if (!login) throw new Error('Set a GitHub username in the Zepp app settings')
      const token = String(this.settings.getItem(KEY_TOKEN) || '').trim()
      if (!token) throw new Error('Add a GitHub token in the Zepp app settings')

      const data = await this.githubGraphQL(token, PROFILE_QUERY, { login })
      if (!data.user) throw new Error('GitHub user "' + login + '" not found')

      const profile = { ...compactProfile(data.user), fetchedAt: Date.now() }
      this.setStatus(true, 'Synced @' + profile.login + ' · ' + profile.total + ' contributions in the last year')
      return profile
    },
  }),
)
