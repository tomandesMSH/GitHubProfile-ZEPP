import { createWidget, widget } from '@zos/ui'
import { COLORS, font, getScreen, hideStatusBar, label, loadProfile } from './common'

// QR code linking to the user's GitHub profile. Opened by swiping left on the
// profile page; swipe right or press back to return.
Page({
  onInit() {
    hideStatusBar()
  },

  build() {
    const s = getScreen()
    const { w, h } = s
    const profile = loadProfile()
    const login = profile && profile.login

    if (!login) {
      label({ x: 0, y: 0, w, h, text_size: font(s, 0.06), color: COLORS.muted, text: 'Sync your profile first' })
      return
    }

    // On round screens the white square (with its corners) must fit inside the circle.
    const side = Math.round(Math.min(w, h) * (s.round ? 0.5 : 0.6))
    const pad = Math.round(side * 0.08)
    const textH = font(s, 0.065) + 12
    const top = Math.round((h - (side + 2 * pad + textH)) / 2)
    const x = Math.round((w - side) / 2)
    const y = top + pad

    createWidget(widget.QRCODE, {
      x, y, w: side, h: side,
      content: 'https://github.com/' + login,
      bg_x: x - pad, bg_y: y - pad, bg_w: side + 2 * pad, bg_h: side + 2 * pad,
      bg_radius: pad,
    })
    label({ x: 0, y: y + side + pad + 8, w, h: textH, text_size: font(s, 0.055), color: COLORS.muted, text: 'github.com/' + login })
  },
})
