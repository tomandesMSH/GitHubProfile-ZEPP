import { BaseSideService } from '@zeppos/zml/base-side'
import { isAvatarUrl, withAvatarSize } from '../shared/avatar'
import { encodeBase64 } from '../shared/b64'
import {
  GITHUB_API_ORIGIN,
  GITHUB_GRAPHQL_URL,
  REPO_CHOICES_QUERY,
  STARS_PAGE_QUERY,
  buildProfileQuery,
  clockLabel,
  compactProfile,
  describeGraphQLFailure,
  getHeader,
  normalizeLogin,
  rateLimitFailure,
} from '../shared/github'
import {
  actionsRunsPath,
  compactChoices,
  compactRepo,
  diffSnapshots,
  formatChanges,
  makeSnapshot,
  missingRepo,
  parseRepoList,
  runFromResponse,
  sumStars,
} from '../shared/repos'

const KEY_USERNAME = 'username'
const KEY_TOKEN = 'token'
const KEY_STATUS = 'status' // JSON { ok, text, time }
const KEY_AVATAR_STATUS = 'avatarStatus' // JSON { ok, text, time }
const KEY_REPOS = 'repos' // JSON array of "name" / "owner/name"; empty = most recently pushed
const KEY_REPO_STATUS = 'repoStatus' // JSON { ok, text, time }
const KEY_SNAPSHOT = 'repoSnapshot' // counts from the previous sync, for "new since last check"
const KEY_ACTIONS_CACHE = 'actionsCache' // { "owner/name": { etag, run } }
const KEY_CHOICES = 'repoChoices' // JSON { login, time, repos: [{ n, s, fork, arch }] } for the settings picker
const KEY_CHOICES_REQUEST = 'repoChoicesRequest' // set by the settings page to ask for the list
const KEY_CHOICES_STATUS = 'repoChoicesStatus' // JSON { ok, text, time }

const STAR_PAGES_MAX = 10 // 1,000 repos is plenty
const LOW_RATE = 100 // warn in settings below this many requests left

const AVATAR_SRC = 'data://download/gh-avatar-src'
const AVATAR_OUT = 'data://download/gh-avatar.png'

// The converted avatar is sent over the messaging channel in base64 chunks the
// watch pulls one by one. (BLE file transfer never reached the app's inbox on
// an Amazfit Bip 6.)
const CHUNK_CHARS = 4096

// GitHub serves photo avatars as JPEG and identicons as PNG. image.convert
// picks its decoder from the file extension, so try JPEG first, then PNG.
const AVATAR_EXTS = ['jpg', 'png']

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

function toBytes(data) {
  if (!data) return null
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  if (typeof data === 'string') {
    // binary string
    const out = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i++) out[i] = data.charCodeAt(i) & 0xff
    return out
  }
  return null
}

function readJSON(settings, key) {
  try {
    return JSON.parse(settings.getItem(key) || 'null')
  } catch (e) {
    return null
  }
}

function errText(err) {
  return (err && err.message) || String(err)
}

async function removeQuietly(path) {
  try {
    if (typeof fs !== 'undefined' && fs.removeFile) await fs.removeFile(path)
  } catch (e) {
    // file may not exist
  }
}

function staged(stage, err) {
  return new Error(stage + ': ' + errText(err))
}

AppSideService(
  BaseSideService({
    onInit() {
      this.avatarBusy = false
    },

    onRequest(req, reply) {
      // Only answer our own methods; ZML's built-in plugins handle theirs.
      if (req.method === 'github.profile') {
        this.getProfile().then(
          (data) => reply(null, { ok: true, data }),
          (err) => {
            this.setStatus(KEY_STATUS, false, errText(err))
            reply(null, { ok: false, error: errText(err) })
          },
        )
      } else if (req.method === 'github.avatar') {
        this.sendAvatar(req.params || {}).then(
          (info) => reply(null, { ok: true, ...info }),
          (err) => {
            this.error('avatar failed: %s', errText(err))
            this.setStatus(KEY_AVATAR_STATUS, false, errText(err))
            reply(null, { ok: false, error: errText(err) })
          },
        )
      } else if (req.method === 'github.avatarChunk') {
        const i = Number((req.params || {}).index)
        const data = this.avatarB64
        if (!data || !(i >= 0)) return reply(null, { ok: false, error: 'no avatar prepared' })
        reply(null, { ok: true, data: data.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS) })
      } else if (req.method === 'github.avatarShown') {
        // The watch reports what it received; shown in the settings Status card.
        const p = req.params || {}
        this.avatarReported = true
        const where = p.path ? ' · ' + p.path : ''
        const size = p.size ? ' · ' + p.size + ' B on watch' : ''
        const from = this.lastConvert ? ' · from .' + this.lastConvert.ext + (this.lastConvert.size ? ' (' + this.lastConvert.size + ' B)' : '') : ''
        this.setStatus(
          KEY_AVATAR_STATUS,
          !!p.ok,
          (p.ok ? 'On watch' : 'Watch: ' + (p.error || 'not received')) + where + size + from,
        )
        reply(null, { ok: true })
      }
    },

    // The settings page cannot call GitHub, so it asks us: it sets
    // repoChoicesRequest (or the username/token changes) and we fill repoChoices.
    // Other keys are ignored, so writing our own keys never loops.
    onSettingsChange(change) {
      const key = change && change.key
      if (key === KEY_CHOICES_REQUEST || key === KEY_USERNAME || key === KEY_TOKEN) {
        this.loadRepoChoices().catch((err) => this.setStatus(KEY_CHOICES_STATUS, false, errText(err)))
      }
    },

    saveChoices(login, connection) {
      this.settings.setItem(
        KEY_CHOICES,
        JSON.stringify({ login: login.toLowerCase(), time: Date.now(), repos: compactChoices(connection) }),
      )
    },

    async loadRepoChoices() {
      const login = normalizeLogin(this.settings.getItem(KEY_USERNAME))
      const token = String(this.settings.getItem(KEY_TOKEN) || '').trim()
      if (!login || !token) return
      if (this.choicesBusy) return
      this.choicesBusy = true
      try {
        this.setStatus(KEY_CHOICES_STATUS, true, 'Loading…')
        const data = await this.githubGraphQL(token, REPO_CHOICES_QUERY, { login })
        if (!data.user) throw new Error('GitHub user "' + login + '" not found')
        this.saveChoices(login, data.user.choices)
        this.setStatus(KEY_CHOICES_STATUS, true, 'Loaded ' + data.user.choices.nodes.length + ' repositories')
      } finally {
        this.choicesBusy = false
      }
    },

    setStatus(key, ok, text) {
      this.settings.setItem(key, JSON.stringify({ ok, text, time: timeLabel() }))
    },

    // The single place where the token is attached to a request. The origin is
    // a constant and `path` must be a plain path, so the token can only ever
    // go to api.github.com.
    async githubRequest(token, path, { method = 'GET', body, headers = {}, timeout = 20000 } = {}) {
      if (typeof path !== 'string' || !/^\/[A-Za-z0-9/._?=&-]*$/.test(path)) throw new Error('Refusing request path')
      const url = GITHUB_API_ORIGIN + path
      return this.fetch({
        url,
        method,
        headers: {
          Authorization: 'bearer ' + token,
          'User-Agent': 'zepp-github-profile',
          ...headers,
        },
        body,
        timeout,
      })
    },

    async githubGraphQL(token, query, variables) {
      const res = await this.githubRequest(token, GITHUB_GRAPHQL_URL.slice(GITHUB_API_ORIGIN.length), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables }),
      })
      const body = parseBody(res.body)
      const failure = describeGraphQLFailure(res.status, body, res.headers)
      if (failure) throw new Error(failure)
      if (!body || !body.data) throw new Error('Empty response from GitHub')
      return body.data
    },

    async getProfile() {
      const login = normalizeLogin(this.settings.getItem(KEY_USERNAME))
      if (!login) throw new Error('Set a GitHub username in the Zepp app settings')
      const token = String(this.settings.getItem(KEY_TOKEN) || '').trim()
      if (!token) throw new Error('Add a GitHub token in the Zepp app settings')

      // One GraphQL request: profile, calendar, stars, repos, rate limit.
      const specs = parseRepoList(this.settings.getItem(KEY_REPOS), login)
      const { query, variables } = buildProfileQuery(login, specs)
      const data = await this.githubGraphQL(token, query, variables)
      if (!data.user) throw new Error('GitHub user "' + login + '" not found')
      let rate = data.rateLimit
      if (data.user.choices) this.saveChoices(login, data.user.choices) // keeps the settings picker fresh

      // Total stars: rarely needs more than the first page.
      let stars = sumStars(data.user.stars.nodes)
      let page = data.user.stars
      for (let i = 1; i < STAR_PAGES_MAX && page.pageInfo.hasNextPage; i++) {
        const last = page.nodes[page.nodes.length - 1]
        if (!last || !last.stargazerCount) break // sorted by stars: the rest have none
        try {
          const more = await this.githubGraphQL(token, STARS_PAGE_QUERY, { login, after: page.pageInfo.endCursor })
          page = more.user.stars
          rate = more.rateLimit || rate
          stars += sumStars(page.nodes)
        } catch (e) {
          break // keep the partial total
        }
      }

      const entries = specs.length
        ? specs.map((spec, i) => (data['p' + i] ? { node: data['p' + i] } : { spec }))
        : ((data.user.recent && data.user.recent.nodes) || []).map((node) => ({ node }))
      const nodes = entries.filter((e) => e.node).map((e) => e.node)

      const actions = await this.getActionsRuns(token, nodes)
      const repos = entries.map((e) => (e.node ? compactRepo(e.node, actions.runs[e.node.nameWithOwner]) : missingRepo(e.spec)))

      // Compare with the previous sync, then remember this one.
      const snapshot = makeSnapshot(login, stars, nodes, actions.runs)
      const changes = diffSnapshots(readJSON(this.settings, KEY_SNAPSHOT), snapshot)
      this.settings.setItem(KEY_SNAPSHOT, JSON.stringify(snapshot))

      const profile = {
        ...compactProfile(data.user),
        stars,
        repos,
        changes,
        actionsNote: actions.note,
        fetchedAt: Date.now(),
      }

      let syncText = 'Synced @' + profile.login + ' · ' + profile.total + ' contributions in the last year'
      if (rate && rate.remaining < LOW_RATE) {
        syncText += ' · only ' + rate.remaining + ' API requests left until ' + clockLabel(Date.parse(rate.resetAt))
      }
      this.setStatus(KEY_STATUS, true, syncText)

      const missing = repos.filter((r) => r.missing).map((r) => r.id)
      const change = changes.first ? 'first check' : formatChanges(changes) || 'no changes'
      let repoText = repos.length + ' repos · ' + change
      if (missing.length) repoText += ' · not found: ' + missing.join(', ')
      if (actions.note) repoText += ' · ' + actions.note
      this.setStatus(KEY_REPO_STATUS, !missing.length && !actions.note, repoText)
      return profile
    },

    // Latest Actions run per repo, one REST request each, in parallel.
    // ETags make unchanged answers a 304, which GitHub does not count against
    // the rate limit. On a rate limit the cached result is reused.
    async getActionsRuns(token, nodes) {
      const cache = readJSON(this.settings, KEY_ACTIONS_CACHE) || {}
      const next = {}
      const runs = {}
      let limited = null
      let failures = 0

      await Promise.all(
        nodes.map(async (node) => {
          const id = node.nameWithOwner
          const cached = cache[id]
          const path = actionsRunsPath(node.owner.login, node.name)
          if (!path) return
          try {
            const res = await this.githubRequest(token, path, {
              headers: {
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                ...(cached && cached.etag ? { 'If-None-Match': cached.etag } : {}),
              },
              timeout: 15000,
            })
            const body = parseBody(res.body)
            if (res.status === 304 && cached) {
              runs[id] = cached.run
              next[id] = cached
              return
            }
            const rl = rateLimitFailure(res.status, body, res.headers)
            if (rl) {
              limited = rl
              throw new Error('rate limited')
            }
            if (res.status === 404) {
              // Actions disabled, or no access to this repo's runs.
              runs[id] = { id: 0, state: 'none', conclusion: '' }
              return
            }
            if (!(res.status >= 200 && res.status < 300)) throw new Error('HTTP ' + res.status)
            runs[id] = runFromResponse(body)
            next[id] = { etag: getHeader(res.headers, 'etag') || '', run: runs[id] }
          } catch (e) {
            if (!limited) failures++
            if (cached) {
              runs[id] = cached.run
              next[id] = cached
            } else runs[id] = { id: 0, state: 'unk', conclusion: '' }
          }
        }),
      )

      this.settings.setItem(KEY_ACTIONS_CACHE, JSON.stringify(next))
      let note = ''
      if (limited) note = 'Build status not updated: ' + limited.message.replace(/^GitHub /, '')
      else if (failures) note = 'Build status unavailable for ' + failures + ' repo' + (failures === 1 ? '' : 's')
      return { runs, note }
    },

    downloadTo(url, filePath) {
      // No headers: nothing but the image request goes to the avatar CDN.
      return new Promise((resolve, reject) => {
        const task = this.download(url, { filePath, timeout: 20000 })
        task.onSuccess = (res) => {
          const code = res && res.statusCode
          if (code && (code < 200 || code >= 300)) reject(new Error('HTTP ' + code))
          else resolve((res && (res.filePath || res.tempFilePath)) || filePath)
        }
        task.onFail = (e) => reject(new Error((e && e.message) || 'failed'))
      })
    },

    async convertAvatar(url) {
      let lastErr = null
      for (const ext of AVATAR_EXTS) {
        const src = AVATAR_SRC + '.' + ext
        let downloaded
        try {
          downloaded = await this.downloadTo(url, src)
        } catch (e) {
          throw staged('download', e)
        }
        try {
          const result = await this.convert({ filePath: downloaded, targetFilePath: AVATAR_OUT })
          const out = result && result.targetFilePath
          if (!out) throw new Error('no output file')
          const size = (result.options && result.options.size) || result.size || 0
          this.lastConvert = { ext, size }
          return { out, src: downloaded }
        } catch (e) {
          lastErr = staged('convert .' + ext, e)
          await removeQuietly(downloaded)
        }
      }
      throw lastErr
    },

    // Download + convert, keep the result in memory and tell the watch how many
    // chunks to pull with github.avatarChunk.
    async sendAvatar({ url, size }) {
      if (!isAvatarUrl(url)) throw new Error('Refusing avatar from unexpected host')
      if (this.avatarBusy) throw new Error('Avatar already being prepared')
      this.avatarBusy = true
      this.avatarReported = false
      this.lastConvert = null
      this.avatarB64 = null
      this.setStatus(KEY_AVATAR_STATUS, true, 'Preparing…')
      let files = null
      try {
        // GitHub's CDN resizes for us: request exactly the pixel size the watch draws.
        files = await this.convertAvatar(withAvatarSize(url, size))
        let bytes
        try {
          if (typeof fs === 'undefined' || !fs.readFile) throw new Error('fs unavailable')
          bytes = toBytes(await fs.readFile(files.out))
          if (!bytes || !bytes.length) throw new Error('empty file')
        } catch (e) {
          throw staged('read', e)
        }
        this.avatarB64 = encodeBase64(bytes)
        const chunks = Math.ceil(this.avatarB64.length / CHUNK_CHARS)
        this.setStatus(KEY_AVATAR_STATUS, true, 'Sending ' + bytes.length + ' B in ' + chunks + ' chunks · from .' + this.lastConvert.ext)
        return { size: bytes.length, chunks }
      } finally {
        this.avatarBusy = false
        if (files) {
          await removeQuietly(files.src)
          await removeQuietly(files.out)
        }
      }
    },
  }),
)
