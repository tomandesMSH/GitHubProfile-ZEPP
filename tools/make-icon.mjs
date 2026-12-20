// Generates assets/common.{r,s}/icon.png: a contribution-grid motif on a
// dark circle. No dependencies; run with `npm run icon`.
import { writeFileSync, mkdirSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const SIZE = 248
const BG = [0x0d, 0x11, 0x17]
const LEVELS = [[0x16, 0x1b, 0x22], [0x0e, 0x44, 0x29], [0x00, 0x6d, 0x32], [0x26, 0xa6, 0x41], [0x39, 0xd3, 0x53]]
const PATTERN = [
  [0, 1, 2, 1, 3],
  [1, 3, 4, 2, 1],
  [2, 4, 3, 4, 2],
  [1, 2, 4, 3, 4],
  [3, 1, 2, 4, 2],
]

const px = Buffer.alloc(SIZE * SIZE * 4)
const c = SIZE / 2
const r = SIZE / 2 - 1
const n = PATTERN.length
const pitch = 30
const cell = 25
const off = Math.round(c - (n * pitch - (pitch - cell)) / 2)

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const i = (y * SIZE + x) * 4
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c)
    const alpha = Math.max(0, Math.min(1, r - d + 0.5)) // anti-aliased edge
    let rgb = BG
    const gx = x - off
    const gy = y - off
    const col = Math.floor(gx / pitch)
    const row = Math.floor(gy / pitch)
    if (gx >= 0 && gy >= 0 && col < n && row < n && gx % pitch < cell && gy % pitch < cell) {
      rgb = LEVELS[PATTERN[row][col]]
    }
    px[i] = rgb[0]
    px[i + 1] = rgb[1]
    px[i + 2] = rgb[2]
    px[i + 3] = Math.round(alpha * 255)
  }
}

const crcTable = Array.from({ length: 256 }, (_, k) => {
  let v = k
  for (let j = 0; j < 8; j++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1
  return v >>> 0
})
const crc32 = (buf) => {
  let v = 0xffffffff
  for (const b of buf) v = crcTable[(v ^ b) & 0xff] ^ (v >>> 8)
  return (v ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
for (let y = 0; y < SIZE; y++) px.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4)
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
])

for (const dir of ['assets/common.r', 'assets/common.s']) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(dir + '/icon.png', png)
}
console.log('wrote icon.png (' + png.length + ' bytes)')
