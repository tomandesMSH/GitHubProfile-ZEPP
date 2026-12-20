import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isAvatarUrl, sniffImageExt, withAvatarSize } from '../shared/avatar.js'

test('avatar host allowlist', () => {
  assert.ok(isAvatarUrl('https://avatars.githubusercontent.com/u/1?v=4&s=96'))
  assert.ok(!isAvatarUrl('http://avatars.githubusercontent.com/u/1'))
  assert.ok(!isAvatarUrl('https://avatars.githubusercontent.com.evil.io/u/1'))
  assert.ok(!isAvatarUrl('https://evil.io/?https://avatars.githubusercontent.com/'))
  assert.ok(!isAvatarUrl(undefined))
})

test('withAvatarSize replaces or adds s=', () => {
  assert.equal(withAvatarSize('https://avatars.githubusercontent.com/u/1?s=200&v=4', 115),
    'https://avatars.githubusercontent.com/u/1?v=4&s=115')
  assert.equal(withAvatarSize('https://avatars.githubusercontent.com/u/1', 999),
    'https://avatars.githubusercontent.com/u/1?s=200')
  assert.equal(withAvatarSize('https://avatars.githubusercontent.com/u/1?v=4', 'x'),
    'https://avatars.githubusercontent.com/u/1?v=4&s=96')
})

test('sniffImageExt', () => {
  assert.equal(sniffImageExt([0x89, 0x50, 0x4e, 0x47, 0x0d]), 'png')
  assert.equal(sniffImageExt([0xff, 0xd8, 0xff, 0xe0]), 'jpg')
  assert.equal(sniffImageExt([0, 0, 0, 0]), null)
})
