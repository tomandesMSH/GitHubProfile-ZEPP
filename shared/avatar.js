// Pure avatar helpers used by the side service (and unit tests).

// Avatars are fetched anonymously and only from GitHub's avatar CDN.
const AVATAR_URL_RE = /^https:\/\/avatars\.githubusercontent\.com\/[^\s]*$/

export function isAvatarUrl(url) {
  return typeof url === 'string' && AVATAR_URL_RE.test(url)
}

/** Ask GitHub's CDN for exactly `size` px by setting the `s` query param. */
export function withAvatarSize(url, size) {
  const s = Math.min(Math.max(Math.round(Number(size) || 96), 32), 200)
  const [base, query = ''] = url.split('?')
  const params = query.split('&').filter((p) => p && !/^s=/.test(p))
  params.push('s=' + s)
  return base + '?' + params.join('&')
}

/** Detect the real image type from magic bytes (GitHub serves PNG or JPEG). */
export function sniffImageExt(bytes) {
  if (!bytes || bytes.length < 4) return null
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  return null
}
