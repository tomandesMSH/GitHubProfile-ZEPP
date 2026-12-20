import { createWidget, widget } from '@zos/ui'
import { COLORS, font, getScreen, hideStatusBar, label, loadProfile, qrTarget } from './common'

// QR code linking to GitHub. Swipe right or press back to return.
// - From the profile (swipe left): your profile, github.com/<login>.
// - From a repo page (swipe left): that repo, github.com/<owner>/<name>.
Page({
  onInit() {
    hideStatusBar()
  },

  build() {
    const s = getScreen()
    const { w, h } = s
    const profile = loadProfile()
    const login = profile && profile.login
    const repo = qrTarget() // "owner/name", or '' for the profile

    if (!repo && !login) {
      label({ x: 0, y: 0, w, h, text_size: font(s, 0.06), color: COLORS.muted, text: 'Sync your profile first' })
      return
    }
    const path = repo || login

    // On round screens the white square (with its corners) must fit inside the circle.
    // A repo needs a second text line, so the code is a little smaller on round screens.
    const side = Math.round(Math.min(w, h) * (s.round ? (repo ? 0.46 : 0.5) : 0.6))
    const pad = Math.round(side * 0.08)
    const textH = font(s, 0.065) + 12
    const subH = repo ? font(s, 0.045) + 8 : 0
    const top = Math.round((h - (side + 2 * pad + textH + subH)) / 2)
    const x = Math.round((w - side) / 2)
    const y = top + pad
    const textY = y + side + pad + 8
    // Keep the caption inside the circle on round screens.
    const textX = s.round ? Math.round(w * 0.14) : Math.round(w * 0.05)

    createWidget(widget.QRCODE, {
      x, y, w: side, h: side,
      content: 'https://github.com/' + path,
      bg_x: x - pad, bg_y: y - pad, bg_w: side + 2 * pad, bg_h: side + 2 * pad,
      bg_radius: pad,
    })
    if (repo) {
      // Repo name on top, the full address below (may be long, so smaller).
      label({ x: textX, y: textY, w: w - 2 * textX, h: textH, text_size: font(s, 0.055), text: repo.split('/')[1] })
      const subX = s.round ? Math.round(w * 0.19) : textX // the circle is narrower down here
      label({ x: subX, y: textY + textH, w: w - 2 * subX, h: subH, text_size: font(s, 0.038), color: COLORS.muted, text: 'github.com/' + repo })
    } else {
      label({ x: 0, y: textY, w, h: textH, text_size: font(s, 0.055), color: COLORS.muted, text: 'github.com/' + login })
    }
  },
})
