import { getDeviceInfo, SCREEN_SHAPE_ROUND } from '@zos/device'
import { LocalStorage } from '@zos/storage'
import * as zosUi from '@zos/ui'
import { createWidget, widget, align, prop, text_style, event } from '@zos/ui'
import { Vibrator, VIBRATOR_SCENE_SHORT_STRONG } from '@zos/sensor'
import { cellColor } from '../shared/grid'

export const COLORS = {
  bg: 0x000000,
  text: 0xffffff,
  muted: 0x8b949e,
  accent: 0x39d353,
  card: 0x161b22,
  border: 0x30363d,
  button: 0x21262d,
  buttonPress: 0x30363d,
  primary: 0x238636,
  primaryPress: 0x2ea043,
  error: 0xf85149,
  disabledBg: 0x0d1117,
  disabledText: 0x484f58,
  grey: 0x6e7681,
  star: 0xe3b341,
}

/** Dot colour for the last GitHub Actions run. */
export function runColor(state) {
  if (state === 'ok') return COLORS.accent
  if (state === 'fail') return COLORS.error
  return COLORS.grey
}

/** The system title bar overlaps the top of the page on square watches; we draw our own header. */
export function hideStatusBar() {
  try {
    if (typeof zosUi.setStatusBarVisible === 'function') zosUi.setStatusBarVisible(false)
  } catch (e) {
    // not supported on this device
  }
}

// Real pixel sizes; getDeviceInfo is not scaled by designWidth.
export function getScreen() {
  const { width, height, screenShape } = getDeviceInfo()
  const round = screenShape === SCREEN_SHAPE_ROUND
  return { w: width, h: height, round, min: Math.min(width, height) }
}

/** Font size as a fraction of the screen width, with a readable floor. */
export function font(screen, ratio) {
  return Math.max(16, Math.round(screen.w * ratio))
}

export function label(props) {
  return createWidget(widget.TEXT, {
    color: COLORS.text,
    align_h: align.CENTER_H,
    align_v: align.CENTER_V,
    text_style: text_style.ELLIPSIS,
    ...props,
  })
}

export function card({ x, y, w, h }) {
  return createWidget(widget.FILL_RECT, { x, y, w, h, radius: Math.round(Math.min(w, h) * 0.18), color: COLORS.card })
}

/**
 * Pill button with an enabled/disabled state. `onTap` is ignored while
 * disabled; the disabled look is applied with prop.MORE (all props resent).
 */
export function button({ primary, onTap, ...props }) {
  const normal = primary ? COLORS.primary : COLORS.button
  const press = primary ? COLORS.primaryPress : COLORS.buttonPress
  const base = { color: COLORS.text, radius: Math.round(props.h / 2), ...props }
  let enabled = true
  const w = createWidget(widget.BUTTON, {
    ...base,
    normal_color: normal,
    press_color: press,
    click_func: () => {
      if (enabled && onTap) onTap()
    },
  })
  return {
    widget: w,
    setEnabled(next) {
      if (next === enabled) return
      enabled = next
      w.setProperty(prop.MORE, {
        ...base,
        normal_color: next ? normal : COLORS.disabledBg,
        press_color: next ? press : COLORS.disabledBg,
        color: next ? COLORS.text : COLORS.disabledText,
      })
    },
  }
}

/**
 * A weeks x 7 grid of rounded cells, created once and recolored by draw().
 * Week columns go left→right, days (Sun..Sat) top→bottom, like GitHub.
 */
export function createGrid({ x, y, weeks, pitch, cell }) {
  const cells = []
  for (let col = 0; col < weeks; col++) {
    const column = []
    for (let dow = 0; dow < 7; dow++) {
      column.push(
        createWidget(widget.FILL_RECT, {
          x: x + col * pitch, y: y + dow * pitch, w: cell, h: cell,
          radius: Math.max(2, Math.round(cell * 0.22)), color: COLORS.bg,
        }),
      )
    }
    cells.push(column)
  }
  return {
    width: weeks * pitch - (pitch - cell),
    height: 7 * pitch - (pitch - cell),
    draw(levels, firstWeek) {
      for (let col = 0; col < weeks; col++) {
        for (let dow = 0; dow < 7; dow++) {
          cells[col][dow].setProperty(prop.COLOR, cellColor(levels, firstWeek + col, dow))
        }
      }
    },
  }
}

// ---- persisted state (survives app restarts; shown offline) ----

const KEY_PROFILE = 'profile'
const KEY_AVATAR = 'avatar'
const KEY_SELECTED_REPO = 'selectedRepo'
const KEY_QR_TARGET = 'qrTarget'

let storage = null
function store() {
  if (!storage) storage = new LocalStorage()
  return storage
}

function readJSON(key) {
  try {
    const raw = store().getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch (e) {
    return null
  }
}

export function loadProfile() {
  const p = readJSON(KEY_PROFILE)
  return p && p.v === 1 ? p : null
}

export function saveProfile(profile) {
  store().setItem(KEY_PROFILE, JSON.stringify(profile))
}

/** { path, key } of the last received avatar file on the watch. */
export function loadAvatar() {
  return readJSON(KEY_AVATAR)
}

export function saveAvatar(avatar) {
  store().setItem(KEY_AVATAR, JSON.stringify(avatar))
}

/** The repo the detail page shows (set by the list before navigating). */
export function selectRepo(id) {
  store().setItem(KEY_SELECTED_REPO, id)
}

export function selectedRepo() {
  return store().getItem(KEY_SELECTED_REPO) || ''
}

/** What the QR page links to: "owner/name" for a repo, '' for the profile. */
export function setQrTarget(repoId) {
  store().setItem(KEY_QR_TARGET, repoId || '')
}

export function qrTarget() {
  return store().getItem(KEY_QR_TARGET) || ''
}

/** Short strong buzz; silently skipped on devices without a motor. */
export function vibrate() {
  try {
    const v = new Vibrator()
    v.setMode({ mode: VIBRATOR_SCENE_SHORT_STRONG })
    v.start()
  } catch (e) {
    // no vibrator
  }
}

/**
 * Make a group of widgets act as one tappable row inside a scrolling page.
 * A tap only counts when the finger did not move (so scrolling never opens it).
 */
export function onTap(widgets, handler) {
  let downY = null
  for (const w of widgets) {
    w.addEventListener(event.CLICK_DOWN, (info) => {
      downY = info && typeof info.y === 'number' ? info.y : 0
    })
    w.addEventListener(event.CLICK_UP, (info) => {
      const y = info && typeof info.y === 'number' ? info.y : 0
      if (downY !== null && Math.abs(y - downY) < 12) handler()
      downY = null
    })
  }
}

export function formatCount(n) {
  if (typeof n !== 'number') return '–'
  if (n >= 100000) return Math.round(n / 1000) + 'k'
  if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k'
  // 2093 -> "2,093"
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

export function clock(ms) {
  const d = new Date(ms)
  const pad = (n) => (n < 10 ? '0' + n : '' + n)
  return pad(d.getHours()) + ':' + pad(d.getMinutes())
}
