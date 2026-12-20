import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_COLOR, LEVEL_COLORS, cellColor, clampOffset, firstWeek, maxOffset, monthLabels, rangeLabel, totalWeeks,
} from '../shared/grid.js'

// 53 weeks starting Sunday 2025-12-21, last day Saturday... trimmed to Wed 2026-12-23 ish.
const start = '2025-12-21'
const days = 52 * 7 + 4
const levels = Array.from({ length: days }, (_, i) => String(i % 5)).join('')

test('window math', () => {
  assert.equal(totalWeeks(levels), 53)
  assert.equal(maxOffset(levels, 16), 37)
  assert.equal(clampOffset(-3, levels, 16), 0)
  assert.equal(clampOffset(999, levels, 16), 37)
  assert.equal(firstWeek(levels, 16, 0), 37)
  assert.equal(firstWeek(levels, 16, 37), 0)
  assert.equal(firstWeek('0123', 16, 0), 0)
})

test('cellColor', () => {
  assert.equal(cellColor('x4', 0, 0), EMPTY_COLOR)
  assert.equal(cellColor('x4', 0, 1), LEVEL_COLORS[4])
  assert.equal(cellColor('x4', 0, 5), EMPTY_COLOR) // future / missing day
  assert.equal(cellColor('x4', -1, 0), EMPTY_COLOR)
})

test('month labels sit on the first week of each month, without overlap', () => {
  const labels = monthLabels(start, levels, 16, 0)
  assert.ok(labels.length >= 3)
  for (let i = 1; i < labels.length; i++) assert.ok(labels[i].col - labels[i - 1].col >= 3)
  const first = monthLabels(start, levels, 16, 37) // oldest window: Dec 21 2025 ...
  assert.equal(first[0].text, 'Jan')
})

test('range label clips padding', () => {
  assert.equal(rangeLabel('2025-12-28', 'xx104203', 16, 0), 'Dec 30 – Jan 4')
  assert.equal(rangeLabel(start, levels, 16, 37), 'Dec 21 – Apr 11')
})
