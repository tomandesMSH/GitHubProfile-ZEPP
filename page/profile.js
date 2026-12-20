import { createWidget, widget, prop, align } from '@zos/ui'
import { push } from '@zos/router'
import { showToast } from '@zos/interaction'
import { BasePage } from '@zeppos/zml/base-page'
import { firstWeek } from '../shared/grid'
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
  loadProfile,
  saveProfile,
} from './common'

// ---------- layouts ----------

// Square screens: header row (avatar left, name/login/status right),
// two stat cards, a mini heatmap of the latest weeks, buttons at the bottom.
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
  const cardW = Math.floor((w - 2 * m - gap) / 2)
  const btnH = Math.round(h * 0.11)
  const btnY = h - m - btnH
  const gridTop = statsY + cardH + Math.round(h * 0.035)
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
    cards: [
      { x: m, y: statsY, w: cardW, h: cardH },
      { x: m + cardW + gap, y: statsY, w: cardW, h: cardH },
    ],
    numSize: font(s, 0.08),
    capSize: font(s, 0.036),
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
  const cardW = Math.round(w * 0.33)
  const cardH = Math.round(h * 0.15)
  const gap = Math.round(w * 0.03)
  const btnY = Math.round(h * 0.71)
  const btnH = Math.round(h * 0.11)
  const statusW = Math.round(w * 0.56)
  return {
    avatar: { x: Math.round((w - A) / 2), y: avatarY, w: A, h: A },
    name,
    login,
    status: { x: Math.round((w - statusW) / 2), y: btnY + btnH + Math.round(h * 0.02), w: statusW, h: Math.round(h * 0.06), text_size: font(s, 0.036) },
    cards: [
      { x: Math.round(w / 2 - gap / 2 - cardW), y, w: cardW, h: cardH },
      { x: Math.round(w / 2 + gap / 2), y, w: cardW, h: cardH },
    ],
    numSize: font(s, 0.07),
    capSize: font(s, 0.036),
    grid: null,
    buttons: [
      { x: Math.round(w / 2 - gap / 2 - cardW), y: btnY, w: cardW, h: btnH },
      { x: Math.round(w / 2 + gap / 2), y: btnY, w: cardW, h: btnH },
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
      hideStatusBar()
    },

    build() {
      const s = getScreen()
      const L = s.round ? roundLayout(s) : squareLayout(s)
      this.L = L
      this.avatarSize = L.avatar.w

      // Avatar placeholder.
      createWidget(widget.FILL_RECT, { ...L.avatar, radius: Math.round(L.avatar.w * 0.2), color: COLORS.card })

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
      this.contribs = stat(L.cards[1], COLORS.accent, 'this year')

      if (L.grid) this.grid = createGrid(L.grid)

      button({ ...L.buttons[0], text: 'Heatmap', text_size: L.btnSize, primary: true, onTap: () => push({ url: 'page/heatmap' }) })
      this.refreshBtn = button({ ...L.buttons[1], text: 'Refresh', text_size: L.btnSize, onTap: () => this.refresh(true) })

      const cached = loadProfile()
      if (cached) this.render(cached)

      this.refresh(false)
    },

    render(p) {
      const display = p.name || p.login
      this.nameText.setProperty(prop.TEXT, display)
      this.loginText.setProperty(prop.TEXT, '@' + p.login)
      this.followers.num.setProperty(prop.TEXT, formatCount(p.followers))
      this.contribs.num.setProperty(prop.TEXT, formatCount(p.ytd))
      this.contribs.cap.setProperty(prop.TEXT, p.year ? 'in ' + p.year : 'this year')
      if (this.grid && p.levels) this.grid.draw(p.levels, firstWeek(p.levels, this.L.grid.weeks, 0))
      if (p.fetchedAt) this.setStatus('Updated ' + clock(p.fetchedAt))
    },

    setStatus(text, isError) {
      if (!this.statusText) return
      this.statusText.setProperty(prop.MORE, { ...this.L.status, text, color: isError ? COLORS.error : COLORS.muted })
    },

    async refresh(manual) {
      if (this.state.busy) return
      this.state.busy = true
      this.refreshBtn.setEnabled(false)
      this.setStatus('Syncing…')
      try {
        const res = await this.request({ method: 'github.profile' }, { timeout: 30000 })
        if (!this.state.alive) return
        if (!res || !res.ok) throw new Error((res && res.error) || 'Sync failed')

        const profile = { ...res.data, fetchedAt: res.data.fetchedAt || Date.now() }
        saveProfile(profile)
        this.render(profile)
      } catch (e) {
        if (!this.state.alive) return
        const msg = (e && e.message) || String(e)
        const offline = /timeout|disconnect|connect/i.test(msg)
        this.setStatus(offline ? 'Phone not reachable' : 'Sync failed', true)
        if (manual || !offline) showToast({ content: msg })
      } finally {
        this.state.busy = false
        if (this.state.alive) this.refreshBtn.setEnabled(true)
      }
    },

    onDestroy() {
      this.state.alive = false
    },
  }),
)
