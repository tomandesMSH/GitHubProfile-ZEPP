// Pure heatmap windowing helpers used by the watch page (and unit tests).

const DAY_MS = 24 * 60 * 60 * 1000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// GitHub dark theme palette, index = contribution level.
export const LEVEL_COLORS = [0x161b22, 0x0e4429, 0x006d32, 0x26a641, 0x39d353]
export const EMPTY_COLOR = 0x000000

export function parseDate(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

export function totalWeeks(levels) {
  return Math.ceil((levels || '').length / 7)
}

export function maxOffset(levels, visibleWeeks) {
  return Math.max(0, totalWeeks(levels) - visibleWeeks)
}

export function clampOffset(offset, levels, visibleWeeks) {
  return Math.min(Math.max(0, Math.round(offset)), maxOffset(levels, visibleWeeks))
}

/**
 * First week index shown for a given offset. offset = number of weeks
 * scrolled back from the most recent week (0 = newest on the right).
 */
export function firstWeek(levels, visibleWeeks, offset) {
  return Math.max(0, totalWeeks(levels) - visibleWeeks - clampOffset(offset, levels, visibleWeeks))
}

/** Color for a cell, or EMPTY_COLOR for padding / future days / out of range. */
export function cellColor(levels, week, dow) {
  if (week < 0) return EMPTY_COLOR
  const ch = levels.charAt(week * 7 + dow)
  if (ch >= '0' && ch <= '4') return LEVEL_COLORS[ch.charCodeAt(0) - 48]
  return EMPTY_COLOR
}

/**
 * Month labels for the visible columns: a label sits on the column whose
 * Sunday is in the first 7 days of the month. Labels closer than `minGap`
 * columns to the previous one are dropped so they do not overlap.
 */
export function monthLabels(start, levels, visibleWeeks, offset, minGap = 3) {
  if (!start) return []
  const startMs = parseDate(start)
  const first = firstWeek(levels, visibleWeeks, offset)
  const labels = []
  let lastCol = -Infinity
  for (let col = 0; col < visibleWeeks; col++) {
    const week = first + col
    if (week >= totalWeeks(levels)) break
    const sunday = new Date(startMs + week * 7 * DAY_MS)
    if (sunday.getUTCDate() <= 7 && col - lastCol >= minGap) {
      labels.push({ col, text: MONTHS[sunday.getUTCMonth()] })
      lastCol = col
    }
  }
  return labels
}

function shortDate(ms) {
  const d = new Date(ms)
  return MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate()
}

/** "Sep 7 – Dec 20" for the visible window, clipped to real days. */
export function rangeLabel(start, levels, visibleWeeks, offset) {
  if (!start || !levels) return ''
  const startMs = parseDate(start)
  const first = firstWeek(levels, visibleWeeks, offset)
  let firstDay = first * 7
  let lastDay = Math.min((first + visibleWeeks) * 7, levels.length) - 1
  while (firstDay <= lastDay && levels.charAt(firstDay) === 'x') firstDay++
  while (lastDay >= firstDay && levels.charAt(lastDay) === 'x') lastDay--
  if (firstDay > lastDay) return ''
  return shortDate(startMs + firstDay * DAY_MS) + ' – ' + shortDate(startMs + lastDay * DAY_MS)
}
