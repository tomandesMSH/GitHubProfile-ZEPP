import { createWidget, widget, align, text_style } from '@zos/ui'
import { push } from '@zos/router'
import { onGesture, offGesture, GESTURE_LEFT } from '@zos/interaction'
import { STAR, runLabel, timeAgo } from '../shared/repos'
import {
  COLORS,
  card,
  font,
  formatCount,
  getScreen,
  hideStatusBar,
  label,
  loadProfile,
  runColor,
  selectedRepo,
  setQrTarget,
} from './common'

// One repo: stars, forks, open issues and PRs, last push, the last Actions run,
// and the titles of the three newest open issues. Scrolls if needed.
// Swipe right-to-left for a QR code of the repo, like on the profile.

function layout(s) {
  const { w, h, round } = s
  const m = Math.round(w * (round ? 0.11 : 0.06))
  const top = Math.round(h * (round ? 0.1 : 0.05))
  const contentW = round ? Math.round(w * 0.78) : w - 2 * m
  const gap = Math.round(w * 0.025)
  return {
    top,
    x: Math.round((w - contentW) / 2),
    contentW,
    gap,
    cardW: Math.floor((contentW - gap) / 2),
    cardH: Math.round(h * 0.13),
    titleSize: font(s, 0.06),
    subSize: font(s, 0.038),
    numSize: font(s, 0.06),
    capSize: font(s, 0.034),
    lineH: Math.round(h * 0.065),
    issueSize: font(s, 0.038),
    bottomPad: Math.round(h * (round ? 0.18 : 0.05)),
  }
}

Page({
  onInit() {
    hideStatusBar()
  },

  build() {
    const s = getScreen()
    const { w, h } = s
    const L = layout(s)
    const profile = loadProfile()
    const id = selectedRepo()
    const repo = profile && profile.repos ? profile.repos.find((r) => r.id === id) : null

    if (!repo) {
      label({ x: 0, y: 0, w, h, text_size: font(s, 0.045), color: COLORS.muted, text: 'Repository not found' })
      return
    }

    onGesture({
      callback: (event) => {
        if (event !== GESTURE_LEFT) return false
        setQrTarget(repo.id)
        push({ url: 'page/qr' })
        return true
      },
    })
    this.gestureBound = true

    let y = L.top
    const titleH = Math.round(h * 0.08)
    label({ x: L.x, y, w: L.contentW, h: titleH, text_size: L.titleSize, text: repo.n })
    y += titleH
    label({ x: L.x, y, w: L.contentW, h: Math.round(h * 0.05), text_size: L.subSize, color: COLORS.muted, text: repo.o })
    y += Math.round(h * 0.07)

    // 2 x 2 numbers.
    const stats = [
      [STAR + ' ' + formatCount(repo.s), 'stars', COLORS.star],
      [formatCount(repo.f), 'forks', COLORS.text],
      [formatCount(repo.i), 'open issues', COLORS.text],
      [formatCount(repo.p), 'open PRs', COLORS.text],
    ]
    stats.forEach(([num, cap, color], i) => {
      const box = {
        x: L.x + (i % 2) * (L.cardW + L.gap),
        y: y + Math.floor(i / 2) * (L.cardH + L.gap),
        w: L.cardW,
        h: L.cardH,
      }
      card(box)
      const numH = Math.round(box.h * 0.58)
      label({ x: box.x, y: box.y + Math.round(box.h * 0.06), w: box.w, h: numH, text_size: L.numSize, color, text: num })
      label({ x: box.x, y: box.y + numH, w: box.w, h: box.h - numH - Math.round(box.h * 0.06), text_size: L.capSize, color: COLORS.muted, text: cap })
    })
    y += 2 * L.cardH + L.gap + Math.round(h * 0.03)

    // Last push and build status.
    label({ x: L.x, y, w: L.contentW, h: L.lineH, text_size: L.subSize, align_h: align.LEFT, text: 'Pushed ' + timeAgo(repo.t) })
    y += L.lineH
    const dot = Math.max(10, Math.round(w * 0.03))
    createWidget(widget.FILL_RECT, {
      x: L.x, y: y + Math.round((L.lineH - dot) / 2), w: dot, h: dot, radius: Math.round(dot / 2), color: runColor(repo.r),
    })
    label({
      x: L.x + dot + Math.round(w * 0.02), y, w: L.contentW - dot - Math.round(w * 0.02), h: L.lineH,
      text_size: L.subSize, align_h: align.LEFT, color: repo.r === 'fail' ? COLORS.error : COLORS.text,
      text: 'Build: ' + runLabel(repo.r, repo.rc),
    })
    y += L.lineH + Math.round(h * 0.02)

    // Newest open issues.
    label({
      x: L.x, y, w: L.contentW, h: L.lineH, text_size: L.capSize, color: COLORS.muted, align_h: align.LEFT,
      text: repo.li && repo.li.length ? 'NEWEST OPEN ISSUES' : 'No open issues',
    })
    y += L.lineH
    const issueH = Math.round(L.issueSize * 2.7) // two lines
    ;(repo.li || []).forEach(([number, title]) => {
      label({
        x: L.x, y, w: L.contentW, h: issueH, text_size: L.issueSize, align_h: align.LEFT, align_v: align.TOP,
        text_style: text_style.WRAP, text: '#' + number + ' ' + title,
      })
      y += issueH + Math.round(h * 0.015)
    })

    createWidget(widget.FILL_RECT, { x: 0, y, w, h: L.bottomPad, color: COLORS.bg })
  },

  onDestroy() {
    if (this.gestureBound) offGesture()
  },
})
