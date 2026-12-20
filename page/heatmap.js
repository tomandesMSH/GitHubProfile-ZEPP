import { createWidget, widget, prop, align, text_style } from '@zos/ui'
import { push } from '@zos/router'
import { onDigitalCrown, offDigitalCrown, KEY_HOME } from '@zos/interaction'
import { COLORS, button, createGrid, font, formatCount, getScreen, hideStatusBar, label, loadProfile } from './common'
import { LEVEL_COLORS, clampOffset, firstWeek, maxOffset, monthLabels, rangeLabel } from '../shared/grid'

const DOW_LABELS = ['', 'M', '', 'W', '', 'F', '']
const PAGE_STEP = 4 // weeks per button press
const CROWN_DEGREES_PER_WEEK = 15

function layout(s) {
  const { w, h, round } = s
  // Round screens: keep everything inside the circle and centered.
  const m = Math.round(w * (round ? 0.11 : 0.06))
  const top = Math.round(h * (round ? 0.09 : 0.05))
  const titleH = Math.round(h * 0.075)
  const subH = Math.round(h * 0.055)
  const headerBottom = top + titleH + subH

  // Bottom row: ‹ | Repos | ›  (arrows scroll the grid, Repos opens the list).
  const btnH = Math.round(h * 0.11)
  const btnGap = Math.round(w * 0.025)
  const btnY = round ? Math.round(h * 0.75) : h - Math.round(w * 0.06) - btnH
  const rowW = round ? Math.round(w * 0.66) : w - 2 * m
  const arrowW = Math.round(rowW * 0.22)
  const midW = rowW - 2 * arrowW - 2 * btnGap
  const rowX = Math.round((w - rowW) / 2)

  const weeks = round ? (w < 420 ? 13 : 14) : w < 360 ? 14 : 16
  const dowW = Math.round(w * 0.055)
  const gridSpace = round ? Math.round(w * 0.78) - dowW : w - 2 * m - dowW
  const pitch = Math.floor((gridSpace + 3) / weeks)
  const cellGap = Math.max(2, Math.round(pitch * 0.16))
  const cell = pitch - cellGap
  const gridW = weeks * pitch - cellGap
  const gridH = 7 * pitch - cellGap
  const monthH = Math.max(16, Math.round(cell * 1.05))
  const legendH = Math.max(12, Math.round(cell * 0.75))
  const legendGap = Math.round(h * 0.025)

  // Center month row + grid + legend between the header and the buttons.
  const blockH = monthH + gridH + legendGap + legendH
  const space = btnY - headerBottom
  const blockTop = headerBottom + Math.max(0, Math.round((space - blockH) / 2))
  const gridX = Math.round((w - (gridW + dowW)) / 2) + dowW
  const gridY = blockTop + monthH

  return {
    m, top, titleH, subH, round,
    weeks, pitch, cell, gridX, gridY, gridW, gridH, dowW, monthH,
    legendY: gridY + gridH + legendGap, legendH,
    buttons: {
      older: { x: rowX, y: btnY, w: arrowW, h: btnH },
      repos: { x: rowX + arrowW + btnGap, y: btnY, w: midW, h: btnH },
      newer: { x: rowX + rowW - arrowW, y: btnY, w: arrowW, h: btnH },
    },
  }
}

Page({
  state: {
    offset: 0,
    crownAcc: 0,
  },

  onInit() {
    hideStatusBar()
  },

  build() {
    const s = getScreen()
    const { w, h } = s
    const L = layout(s)
    this.L = L
    const profile = loadProfile()
    this.profile = profile

    // Header: title + yearly total on one line (centered on round), range below.
    const titleSize = font(s, 0.06)
    const subSize = font(s, 0.038)
    if (L.round) {
      label({ x: L.m, y: L.top, w: w - 2 * L.m, h: L.titleH, text_size: titleSize, text: 'Contributions' })
      this.rangeText = label({ x: L.m, y: L.top + L.titleH, w: w - 2 * L.m, h: L.subH, text_size: subSize, color: COLORS.muted, text: '' })
    } else {
      const half = Math.round((w - 2 * L.m) * 0.62)
      label({ x: L.m, y: L.top, w: half, h: L.titleH, text_size: titleSize, align_h: align.LEFT, text: 'Contributions' })
      this.totalText = label({
        x: L.m + half, y: L.top, w: w - 2 * L.m - half, h: L.titleH,
        text_size: titleSize, color: COLORS.accent, align_h: align.RIGHT, text: '',
      })
      this.rangeText = label({ x: L.m, y: L.top + L.titleH, w: half, h: L.subH, text_size: subSize, color: COLORS.muted, align_h: align.LEFT, text: '' })
      label({
        x: L.m + half, y: L.top + L.titleH, w: w - 2 * L.m - half, h: L.subH,
        text_size: subSize, color: COLORS.muted, align_h: align.RIGHT, text: 'last year',
      })
    }

    if (!profile || !profile.levels) {
      label({
        x: Math.round(w * 0.15), y: Math.round(h * 0.35), w: Math.round(w * 0.7), h: Math.round(h * 0.3),
        text_size: font(s, 0.045), color: COLORS.muted, text_style: text_style.WRAP,
        text: 'No data yet.\nGo back and tap Refresh.',
      })
      return
    }

    // Day-of-week labels.
    const small = Math.max(14, Math.round(L.cell * 0.8))
    DOW_LABELS.forEach((text, dow) => {
      if (!text) return
      label({
        x: L.gridX - L.dowW, y: L.gridY + dow * L.pitch, w: L.dowW - 3, h: L.cell,
        text_size: small, color: COLORS.muted, align_h: align.LEFT, text,
      })
    })

    // Month labels (pool, reused while scrolling).
    this.monthPool = []
    for (let i = 0; i < Math.ceil(L.weeks / 3) + 1; i++) {
      this.monthPool.push(
        createWidget(widget.TEXT, {
          x: L.gridX, y: L.gridY - L.monthH, w: L.pitch * 3, h: L.monthH,
          text_size: small, color: COLORS.muted, align_h: align.LEFT, align_v: align.CENTER_V, text: '',
        }),
      )
    }

    this.grid = createGrid({ x: L.gridX, y: L.gridY, weeks: L.weeks, pitch: L.pitch, cell: L.cell })

    // Legend: Less ■■■■■ More, right-aligned under the grid (centered on round).
    const lg = L.legendH
    const lgGap = Math.max(3, Math.round(lg * 0.3))
    const wordW = Math.round(small * 2.6)
    const legendW = wordW * 2 + LEVEL_COLORS.length * (lg + lgGap) + lgGap
    const legendX = L.round ? Math.round((w - legendW) / 2) : L.gridX + L.gridW - legendW
    label({ x: legendX, y: L.legendY - 4, w: wordW, h: lg + 8, text_size: small, color: COLORS.muted, align_h: align.RIGHT, text: 'Less' })
    LEVEL_COLORS.forEach((color, i) => {
      createWidget(widget.FILL_RECT, {
        x: legendX + wordW + lgGap + i * (lg + lgGap), y: L.legendY, w: lg, h: lg,
        radius: Math.max(2, Math.round(lg * 0.22)),
        // Level 0 is near-black; lift it slightly so it reads as a swatch.
        color: i === 0 ? COLORS.border : color,
      })
    })
    label({
      x: legendX + wordW + lgGap + LEVEL_COLORS.length * (lg + lgGap), y: L.legendY - 4, w: wordW, h: lg + 8,
      text_size: small, color: COLORS.muted, align_h: align.LEFT, text: 'More',
    })

    // Navigation: both always visible; the unavailable direction is dimmed.
    const btnSize = font(s, 0.045)
    this.olderBtn = button({ ...L.buttons.older, text: '‹', text_size: Math.round(btnSize * 1.4), onTap: () => this.scrollBy(PAGE_STEP) })
    button({ ...L.buttons.repos, text: 'Repos', text_size: btnSize, primary: true, onTap: () => push({ url: 'page/repos' }) })
    this.newerBtn = button({ ...L.buttons.newer, text: '›', text_size: Math.round(btnSize * 1.4), onTap: () => this.scrollBy(-PAGE_STEP) })

    this.redraw()

    // Digital crown scrolls week by week (devices without a crown just use the buttons).
    try {
      onDigitalCrown({
        callback: (key, degree) => {
          if (key !== KEY_HOME) return
          this.state.crownAcc += degree
          const steps = Math.trunc(this.state.crownAcc / CROWN_DEGREES_PER_WEEK)
          if (steps) {
            this.state.crownAcc -= steps * CROWN_DEGREES_PER_WEEK
            this.scrollBy(steps)
          }
        },
      })
      this.crownBound = true
    } catch (e) {
      this.crownBound = false
    }
  },

  scrollBy(weeks) {
    const { levels } = this.profile
    const next = clampOffset(this.state.offset + weeks, levels, this.L.weeks)
    if (next === this.state.offset) return
    this.state.offset = next
    this.redraw()
  },

  redraw() {
    const L = this.L
    const { levels, start, total } = this.profile
    const { offset } = this.state

    this.grid.draw(levels, firstWeek(levels, L.weeks, offset))

    const months = monthLabels(start, levels, L.weeks, offset)
    this.monthPool.forEach((t, i) => {
      const mo = months[i]
      t.setProperty(prop.MORE, {
        x: L.gridX + (mo ? mo.col : 0) * L.pitch,
        y: L.gridY - L.monthH,
        w: L.pitch * 3,
        h: L.monthH,
        text: mo ? mo.text : '',
      })
    })

    const range = rangeLabel(start, levels, L.weeks, offset)
    if (L.round) this.rangeText.setProperty(prop.TEXT, range + ' · ' + formatCount(total))
    else {
      this.rangeText.setProperty(prop.TEXT, range)
      this.totalText.setProperty(prop.TEXT, formatCount(total))
    }

    this.olderBtn.setEnabled(offset < maxOffset(levels, L.weeks))
    this.newerBtn.setEnabled(offset > 0)
  },

  onDestroy() {
    if (this.crownBound) offDigitalCrown()
  },
})
