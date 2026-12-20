import { BaseSideService } from '@zeppos/zml/base-side'
import { isAvatarUrl, withAvatarSize } from '../shared/avatar'
import { encodeBase64 } from '../shared/b64'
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
const KEY_AVATAR_STATUS = 'avatarStatus' // JSON { ok, text, time }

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

    setStatus(key, ok, text) {
      this.settings.setItem(key, JSON.stringify({ ok, text, time: timeLabel() }))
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
      this.setStatus(KEY_STATUS, true, 'Synced @' + profile.login + ' · ' + profile.total + ' contributions in the last year')
      return profile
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
