import { createWidget, widget, align, text_style } from '@zos/ui'
import { push } from '@zos/router'
import { STAR } from '../shared/repos'
import {
  COLORS,
  font,
  formatCount,
  getScreen,
  hideStatusBar,
  label,
  loadProfile,
  onTap,
  runColor,
  selectRepo,
} from './common'

// List of the pinned (or most recently pushed) repos. Each row: Actions dot,
// name, stars / open issues / open PRs. Tap a row for the detail page.
// The page scrolls freely (crown or swipe) when the list is taller than the screen.

function layout(s) {
  const { w, h, round } = s
  const m = Math.round(w * (round ? 0.1 : 0.06))
  const top = Math.round(h * (round ? 0.1 : 0.05))
  const rowW = round ? Math.round(w * 0.8) : w - 2 * m
  const rowH = Math.round(h * (round ? 0.15 : 0.155))
  return {
    top,
    titleH: Math.round(h * 0.075),
    subH: Math.round(h * 0.05),
    rowX: Math.round((w - rowW) / 2),
    rowW,
    rowH,
    rowGap: Math.round(h * 0.02),
    pad: Math.round(w * 0.04),
    dot: Math.max(10, Math.round(w * 0.032)),
    nameSize: font(s, 0.048),
    statSize: font(s, 0.036),
    // Round screens: room to scroll the last row up to the middle.
    bottomPad: Math.round(h * (round ? 0.2 : 0.05)),
  }
}

function plural(n, word) {
  return formatCount(n) + ' ' + word + (n === 1 ? '' : 's')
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
    const repos = (profile && profile.repos) || []

    label({ x: 0, y: L.top, w, h: L.titleH, text_size: font(s, 0.06), text: 'Repositories' })
    const sub = profile && typeof profile.stars === 'number' ? STAR + ' ' + formatCount(profile.stars) + ' total · ' + plural(repos.length, 'repo') : ''
    label({ x: 0, y: L.top + L.titleH, w, h: L.subH, text_size: font(s, 0.038), color: COLORS.muted, text: sub })

    let y = L.top + L.titleH + L.subH + Math.round(h * 0.02)

    if (!repos.length) {
      label({
        x: Math.round(w * 0.15), y, w: Math.round(w * 0.7), h: Math.round(h * 0.3),
        text_size: font(s, 0.045), color: COLORS.muted, text_style: text_style.WRAP,
        text: 'No repositories yet.\nGo back and tap Refresh.',
      })
      return
    }

    // Build status could not be refreshed (e.g. rate limit): say so above the list.
    if (profile.actionsNote) {
      const noteH = Math.round(h * 0.09)
      label({
        x: L.rowX, y, w: L.rowW, h: noteH, text_size: font(s, 0.034), color: COLORS.muted,
        text_style: text_style.WRAP, text: profile.actionsNote,
      })
      y += noteH + Math.round(h * 0.01)
    }

    repos.forEach((repo) => {
      const card = createWidget(widget.FILL_RECT, {
        x: L.rowX, y, w: L.rowW, h: L.rowH, radius: Math.round(L.rowH * 0.22), color: COLORS.card,
      })
      const nameY = y + Math.round(L.rowH * 0.1)
      const nameH = Math.round(L.rowH * 0.46)
      const dot = createWidget(widget.FILL_RECT, {
        x: L.rowX + L.pad, y: nameY + Math.round((nameH - L.dot) / 2), w: L.dot, h: L.dot,
        radius: Math.round(L.dot / 2), color: repo.missing ? COLORS.border : runColor(repo.r),
      })
      const textX = L.rowX + L.pad + L.dot + Math.round(w * 0.025)
      const textW = L.rowX + L.rowW - L.pad - textX
      const name = label({ x: textX, y: nameY, w: textW, h: nameH, text_size: L.nameSize, align_h: align.LEFT, text: repo.n })
      const stats = label({
        x: textX, y: nameY + nameH, w: textW, h: Math.round(L.rowH * 0.36),
        text_size: L.statSize, color: COLORS.muted, align_h: align.LEFT,
        text: repo.missing
          ? 'Not found or no access'
          : STAR + ' ' + formatCount(repo.s) + ' · ' + plural(repo.i, 'issue') + ' · ' + formatCount(repo.p) + ' PR' + (repo.p === 1 ? '' : 's'),
      })
      if (!repo.missing) {
        onTap([card, dot, name, stats], () => {
          selectRepo(repo.id)
          push({ url: 'page/repo' })
        })
      }
      y += L.rowH + L.rowGap
    })

    // Spacer so the page can scroll past the last row.
    createWidget(widget.FILL_RECT, { x: 0, y, w, h: L.bottomPad, color: COLORS.bg })
  },
})
