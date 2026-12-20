import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decodeBase64, encodeBase64 } from '../shared/b64.js'

test('base64 matches Node and round-trips all lengths', () => {
  for (let len = 0; len < 40; len++) {
    const bytes = Uint8Array.from({ length: len }, (_, i) => (i * 97 + len * 13) & 0xff)
    const enc = encodeBase64(bytes)
    assert.equal(enc, Buffer.from(bytes).toString('base64'))
    assert.deepEqual(Array.from(decodeBase64(enc)), Array.from(bytes))
  }
})

test('decodes chunked concatenation of a large payload', () => {
  const bytes = Uint8Array.from({ length: 15808 }, (_, i) => (i * 31) & 0xff)
  const enc = encodeBase64(bytes)
  const chunks = []
  for (let i = 0; i < enc.length; i += 4096) chunks.push(enc.slice(i, i + 4096))
  assert.deepEqual(Array.from(decodeBase64(chunks.join(''))), Array.from(bytes))
})
