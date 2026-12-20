import { createWidget, widget, prop, align } from '@zos/ui'
import { push } from '@zos/router'
import { showToast, onGesture, offGesture, GESTURE_LEFT } from '@zos/interaction'
import { rmSync, statSync, writeFileSync } from '@zos/fs'
import { BasePage } from '@zeppos/zml/base-page'
import { decodeBase64 } from '../shared/b64'
import { firstWeek } from '../shared/grid'
import { formatChanges, isAlert } from '../shared/repos'
import {
  COLORS,
  button,
  card,
  clock,
  createGrid,
  font,
  formatCount,
  getScreen,
  hideStatusBar,
  label,
  loadAvatar,
  loadProfile,
  saveAvatar,
  saveProfile,
  setQrTarget,
  vibrate,
} from './common'

// ---------- layouts ----------

// Square screens: header row (avatar left, name/login/status right),
// three stat cards, the changes line, a mini heatmap of the latest weeks,
// buttons at the bottom.
function squareLayout(s) {
  const { w, h } = s
  const m = Math.round(w * 0.06)
  const top = Math.round(h * 0.05)
  const A = Math.round(w * 0.21)
  const textX = m + A + Math.round(w * 0.04)
  const textW = w - textX - m
  const statsY = top + A + Math.round(h * 0.035)
  const cardH = Math.round(h * 0.16)
  const gap = Math.round(w * 0.03)
  const cardW = Math.floor((w - 2 * m - 2 * gap) / 3)
  const btnH = Math.round(h * 0.11)
  const btnY = h - m - btnH
  const changesY = statsY + cardH + Math.round(h * 0.012)
  const changesH = Math.round(h * 0.06)
  const gridTop = changesY + changesH + Math.round(h * 0.015)
  let pitch = Math.max(8, Math.floor(w * 0.05))
  // Shrink cells if the grid would collide with the buttons.
  while (pitch > 8 && gridTop + 7 * pitch > btnY - Math.round(h * 0.03)) pitch--
  const cellGap = Math.max(2, Math.round(pitch * 0.16))
  const weeks = Math.floor((w - 2 * m + cellGap) / pitch)
  const gridW = weeks * pitch - cellGap
  const btnW = Math.floor((w - 2 * m - gap) / 2)
  return {
    avatar: { x: m, y: top, w: A, h: A },
    name: { x: textX, y: top, w: textW, h: Math.round(A * 0.42), text_size: font(s, 0.068), align_h: align.LEFT },
    login: { x: textX, y: top + Math.round(A * 0.42), w: textW, h: Math.round(A * 0.3), text_size: font(s, 0.045), align_h: align.LEFT },
    status: { x: textX, y: top + Math.round(A * 0.72), w: textW, h: Math.round(A * 0.28), text_size: font(s, 0.036), align_h: align.LEFT },
    cards: [0, 1, 2].map((i) => ({ x: m + i * (cardW + gap), y: statsY, w: cardW, h: cardH })),
    numSize: font(s, 0.07),
    capSize: font(s, 0.036),
    changes: { x: m, y: changesY, w: w - 2 * m, h: changesH, text_size: font(s, 0.04) },
    grid: { x: Math.round((w - gridW) / 2), y: gridTop, weeks, pitch, cell: pitch - cellGap },
    buttons: [
      { x: m, y: btnY, w: btnW, h: btnH },
      { x: m + btnW + gap, y: btnY, w: btnW, h: btnH },
    ],
    btnSize: font(s, 0.045),
  }
}

// Round screens: everything centered and kept inside the circle.
function roundLayout(s) {
  const { w, h } = s
  const A = Math.round(s.min * 0.24)
  const avatarY = Math.round(h * 0.07)
  const textW = Math.round(w * 0.78)
  const textX = Math.round((w - textW) / 2)
  let y = avatarY + A + Math.round(h * 0.02)
  const name = { x: textX, y, w: textW, h: Math.round(h * 0.08), text_size: font(s, 0.065) }
  y += Math.round(h * 0.075)
  const login = { x: textX, y, w: textW, h: Math.round(h * 0.06), text_size: font(s, 0.045) }
  y += Math.round(h * 0.075)
  const cardW = Math.round(w * 0.26)
  const cardH = Math.round(h * 0.15)
  const gap = Math.round(w * 0.025)
  const btnW = Math.round(w * 0.33)
  const btnY = Math.round(h * 0.71)
  const btnH = Math.round(h * 0.11)
  const statusW = Math.round(w * 0.56)
  return {
    avatar: { x: Math.round((w - A) / 2), y: avatarY, w: A, h: A },
    name,
    login,
    status: { x: Math.round((w - statusW) / 2), y: btnY + btnH + Math.round(h * 0.02), w: statusW, h: Math.round(h * 0.06), text_size: font(s, 0.036) },
    cards: [-1, 0, 1].map((i) => ({ x: Math.round(w / 2 - cardW / 2 + i * (cardW + gap)), y, w: cardW, h: cardH })),
    numSize: font(s, 0.06),
    capSize: font(s, 0.034),
    changes: { x: textX, y: y + cardH, w: textW, h: btnY - y - cardH, text_size: font(s, 0.038) },
    grid: null,
    buttons: [
      { x: Math.round(w / 2 - gap / 2 - btnW), y: btnY, w: btnW, h: btnH },
      { x: Math.round(w / 2 + gap / 2), y: btnY, w: btnW, h: btnH },
    ],
    btnSize: font(s, 0.045),
  }
}

// ---------- page ----------

Page(
  BasePage({
    state: {
      busy: false,
      alive: true,
    },

    onInit() {
      this.state.alive = true
      this.avatarBusy = false
      hideStatusBar()
    },

    build() {
      const s = getScreen()
      const L = s.round ? roundLayout(s) : squareLayout(s)
      this.L = L
      this.avatarSize = L.avatar.w

      // Avatar placeholder with initials; the real image is drawn on top when it arrives.
      createWidget(widget.FILL_RECT, { ...L.avatar, radius: Math.round(L.avatar.w * 0.2), color: COLORS.card })
      this.initials = label({ ...L.avatar, text_size: Math.round(L.avatar.w * 0.42), color: COLORS.muted, text: '' })

      this.nameText = label({ ...L.name, text: '' })
      this.loginText = label({ ...L.login, color: COLORS.muted, text: '' })
      this.statusText = label({ ...L.status, color: COLORS.muted, text: '' })

      // Stat cards: number on top, caption below.
      const stat = (box, color, caption) => {
        card(box)
        const numH = Math.round(box.h * 0.58)
        const num = label({ x: box.x, y: box.y + Math.round(box.h * 0.08), w: box.w, h: numH, text_size: L.numSize, color, text: '–' })
        const cap = label({ x: box.x, y: box.y + numH, w: box.w, h: box.h - numH - Math.round(box.h * 0.06), text_size: L.capSize, color: COLORS.muted, text: caption })
        return { num, cap }
      }
      this.followers = stat(L.cards[0], COLORS.text, 'followers')
      this.starsStat = stat(L.cards[1], COLORS.star, 'stars')
      this.contribs = stat(L.cards[2], COLORS.accent, 'this year')
      this.changesText = label({ ...L.changes, color: COLORS.muted, text: '' })

      if (L.grid) this.grid = createGrid(L.grid)

      button({ ...L.buttons[0], text: 'Details', text_size: L.btnSize, primary: true, onTap: () => push({ url: 'page/heatmap' }) })
      this.refreshBtn = button({ ...L.buttons[1], text: 'Refresh', text_size: L.btnSize, onTap: () => this.refresh(true) })

      const cached = loadProfile()
      if (cached) this.render(cached)
      const avatar = loadAvatar()
      if (avatar && avatar.path) this.showAvatar(avatar.path)

      // Swipe right-to-left opens the QR code of the GitHub profile.
      onGesture({
        callback: (event) => {
          if (event !== GESTURE_LEFT) return false
          setQrTarget('')
          push({ url: 'page/qr' })
          return true
        },
      })

      this.refresh(false)
    },

    render(p) {
      const display = p.name || p.login
      this.nameText.setProperty(prop.TEXT, display)
      this.loginText.setProperty(prop.TEXT, '@' + p.login)
      this.initials.setProperty(prop.TEXT, display ? display.charAt(0).toUpperCase() : '')
      this.followers.num.setProperty(prop.TEXT, formatCount(p.followers))
      this.starsStat.num.setProperty(prop.TEXT, typeof p.stars === 'number' ? formatCount(p.stars) : '–')
      this.renderChanges(p.changes)
      this.contribs.num.setProperty(prop.TEXT, formatCount(p.ytd))
      this.contribs.cap.setProperty(prop.TEXT, p.year ? 'in ' + p.year : 'this year')
      if (this.grid && p.levels) this.grid.draw(p.levels, firstWeek(p.levels, this.L.grid.weeks, 0))
      if (p.fetchedAt) this.setStatus('Updated ' + clock(p.fetchedAt))
    },

    // "+3 ★ · 1 new issue" since the previous sync, in red when a build failed.
    renderChanges(c) {
      let text = ''
      let color = COLORS.muted
      if (c && c.first) text = 'First check: changes show from the next sync'
      else if (c) {
        text = formatChanges(c)
        if (text) color = c.failed && c.failed.length ? COLORS.error : COLORS.accent
        else text = 'No changes since ' + clock(c.since)
      }
      this.changesText.setProperty(prop.MORE, { ...this.L.changes, text, color })
    },

    setStatus(text, isError) {
      if (!this.statusText) return
      this.statusText.setProperty(prop.MORE, { ...this.L.status, text, color: isError ? COLORS.error : COLORS.muted })
    },

    showAvatar(path) {
      if (!this.state.alive || !this.L) return
      const props = { ...this.L.avatar, src: path, auto_scale: true }
      if (this.avatarImg) this.avatarImg.setProperty(prop.MORE, props)
      else {
        this.avatarImg = createWidget(widget.IMG, props)
        this.roundAvatarCorners()
      }
    },

    // IMG has no corner radius, so mask the corners: a background-colored
    // stroke just outside the image whose inner edge has the wanted radius
    // (inner radius = outer radius - line width). Created after the IMG so it
    // is drawn on top.
    roundAvatarCorners() {
      const a = this.L.avatar
      const r = Math.round(a.w * 0.2)
      const t = Math.max(4, Math.round(r * 0.5))
      createWidget(widget.STROKE_RECT, {
        x: a.x - t, y: a.y - t, w: a.w + 2 * t, h: a.h + 2 * t,
        radius: r + t, line_width: t, color: COLORS.bg,
      })
    },

    async refresh(manual) {
      if (this.state.busy) return
      this.state.busy = true
      this.refreshBtn.setEnabled(false)
      this.setStatus('Syncing…')
      try {
        const res = await this.request({ method: 'github.profile' }, { timeout: 45000 })
        if (!this.state.alive) return
        if (!res || !res.ok) throw new Error((res && res.error) || 'Sync failed')

        const profile = { ...res.data, fetchedAt: res.data.fetchedAt || Date.now() }
        saveProfile(profile)
        this.render(profile)

        // Only fresh results buzz (never the cached copy shown on launch).
        if (isAlert(profile.changes)) {
          vibrate()
          showToast({ content: formatChanges(profile.changes) })
        }

        // Re-send the avatar when it changed, was never confirmed, or on a manual refresh.
        const key = profile.avatarUrl + '#' + this.avatarSize
        const avatar = loadAvatar()
        if (manual || !avatar || avatar.key !== key) this.requestAvatar(profile.avatarUrl, key)
      } catch (e) {
        if (!this.state.alive) return
        const msg = (e && e.message) || String(e)
        const offline = /timeout|disconnect|connect/i.test(msg)
        const limited = /rate limit/i.test(msg)
        // Rate limits: "GitHub rate limit reached. Try again after 14:32." -> "Rate limited until 14:32"
        const until = (msg.match(/after (\d\d:\d\d)/) || [])[1]
        this.setStatus(offline ? 'Phone not reachable' : limited ? 'Rate limited' + (until ? ' until ' + until : '') : 'Sync failed', true)
        if (manual || !offline) showToast({ content: msg })
      } finally {
        this.state.busy = false
        if (this.state.alive) this.refreshBtn.setEnabled(true)
      }
    },

    // The phone converts the avatar to the watch's image format; the watch pulls
    // it in base64 chunks over messaging, writes it to /data and shows it.
    async requestAvatar(url, key) {
      if (this.avatarBusy) return
      this.avatarBusy = true
      try {
        const res = await this.request(
          { method: 'github.avatar', params: { url, size: this.avatarSize } },
          { timeout: 60000 },
        )
        if (!this.state.alive) return
        if (!res || !res.ok) {
          console.log('avatar: ' + (res && res.error))
          return
        }

        let b64 = ''
        for (let i = 0; i < res.chunks; i++) {
          const part = await this.request({ method: 'github.avatarChunk', params: { index: i } }, { timeout: 20000 })
          if (!this.state.alive) return
          if (!part || !part.ok) throw new Error('chunk ' + i + ': ' + ((part && part.error) || 'failed'))
          b64 += part.data
        }
        const bytes = decodeBase64(b64)
        if (bytes.length !== res.size) throw new Error('size mismatch ' + bytes.length + '/' + res.size)

        // New file name each time so the IMG widget does not reuse a cached image.
        const name = 'gh-avatar-' + Date.now() + '.png'
        writeFileSync({ path: name, data: bytes.buffer })
        const path = 'data://' + name

        const previous = loadAvatar()
        saveAvatar({ path, file: name, key })
        this.showAvatar(path)
        this.reportAvatar(true, '', path, name)
        if (previous && previous.file && previous.file !== name) {
          try {
            rmSync({ path: previous.file })
          } catch (e) {
            // already gone
          }
        }
      } catch (e) {
        const msg = (e && e.message) || String(e)
        console.log('avatar failed: ' + msg)
        if (this.state.alive) this.reportAvatar(false, msg)
      } finally {
        this.avatarBusy = false
      }
    },

    reportAvatar(ok, error, path, file) {
      let size = 0
      if (file) {
        try {
          const st = statSync({ path: file })
          size = (st && st.size) || 0
        } catch (e) {
          // ignore
        }
      }
      this.request(
        { method: 'github.avatarShown', params: { ok, error: error || '', path: path || '', size } },
        { timeout: 10000 },
      ).catch(() => {})
    },

    onDestroy() {
      this.state.alive = false
      offGesture()
    },
  }),
)
