// Regenerates icons/counter-{16,48,128}.png from pure geometry (no image deps).
// Design: a black disc cut corner-to-corner by a white diagonal band
// (bottom-left -> top-right). The upper-left half carries a white "-" and
// the lower-right half a white "+", each centered in its own half. Every
// size is rendered natively (not scaled down) and antialiased by
// supersampling, so edges stay smooth at every resolution.
//
// Run: node scripts/gen-icons.mjs

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'icons');

// --- minimal PNG encoder (signature + IHDR + IDAT + IEND, color type 6 = RGBA) ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function png(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type: RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  // raw scanlines: filter byte 0 (none) + width*4 bytes per row
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idatData = deflateSync(raw);

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdrData),
    chunk('IDAT', idatData),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- geometry ---

// Fractions of the canvas size, shared across resolutions so the mark reads
// the same way at every scale.
const GEOMETRY = {
  discRadius: 0.47,
  bandThickness: 0.07,
  glyphBarLength: 0.22,
  glyphStroke: 0.07,
  glyphOffset: 0.22, // perpendicular distance from center to each glyph's own center
};

// At 16px the "-"/"+" glyphs collapse to illegible smudges once they're
// composited with the diagonal band and antialiasing -- there just aren't
// enough pixels left inside each half of the disc. So the 16px icon drops
// the glyphs and keeps only the disc + diagonal band, which still reads
// clearly as the decrement/increment mark at a glance.
const SIZE_CONFIG = {
  16: { includeGlyphs: false },
  48: { includeGlyphs: true },
  128: { includeGlyphs: true },
};

const SUPERSAMPLE = 8; // NxN sub-samples per pixel for antialiasing

function render(size, { includeGlyphs }) {
  const cx = size / 2;
  const cy = size / 2;
  const r = GEOMETRY.discRadius * size;
  const halfBand = (GEOMETRY.bandThickness * size) / 2;
  const halfStroke = (GEOMETRY.glyphStroke * size) / 2;
  const halfBar = (GEOMETRY.glyphBarLength * size) / 2;
  const offset = GEOMETRY.glyphOffset * size;
  const INV_SQRT2 = Math.SQRT1_2;

  // Glyph centers sit perpendicular to the diagonal, offset toward each
  // half: upper-left for "-", lower-right for "+".
  const minusCx = cx - offset * INV_SQRT2;
  const minusCy = cy - offset * INV_SQRT2;
  const plusCx = cx + offset * INV_SQRT2;
  const plusCy = cy + offset * INV_SQRT2;

  function inRect(x, y, rcx, rcy, halfW, halfH) {
    return Math.abs(x - rcx) <= halfW && Math.abs(y - rcy) <= halfH;
  }

  const rgba = Buffer.alloc(size * size * 4);
  const step = 1 / SUPERSAMPLE;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let discCount = 0;
      let whiteCount = 0;

      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        const y = py + (sy + 0.5) * step;
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const x = px + (sx + 0.5) * step;

          const dx = x - cx;
          const dy = y - cy;
          if (dx * dx + dy * dy > r * r) continue;
          discCount++;

          // signed distance from the bottom-left -> top-right diagonal
          const s = (dx + dy) * INV_SQRT2;
          let white = Math.abs(s) <= halfBand;

          if (!white && includeGlyphs) {
            if (inRect(x, y, minusCx, minusCy, halfBar, halfStroke)) white = true;
            else if (
              inRect(x, y, plusCx, plusCy, halfBar, halfStroke) ||
              inRect(x, y, plusCx, plusCy, halfStroke, halfBar)
            )
              white = true;
          }

          if (white) whiteCount++;
        }
      }

      const total = SUPERSAMPLE * SUPERSAMPLE;
      const discCoverage = discCount / total;
      const i = (py * size + px) * 4;

      if (discCoverage === 0) {
        rgba[i] = 0;
        rgba[i + 1] = 0;
        rgba[i + 2] = 0;
        rgba[i + 3] = 0;
        continue;
      }

      const whiteFrac = whiteCount / discCount; // fraction of the disc portion that's white
      const level = Math.round(whiteFrac * 255);
      rgba[i] = level;
      rgba[i + 1] = level;
      rgba[i + 2] = level;
      rgba[i + 3] = Math.round(discCoverage * 255);
    }
  }

  return rgba;
}

mkdirSync(outDir, { recursive: true });

for (const size of [16, 48, 128]) {
  const rgba = render(size, SIZE_CONFIG[size]);
  const buf = png(size, size, rgba);
  writeFileSync(path.join(outDir, `counter-${size}.png`), buf);
  console.log(`wrote icons/counter-${size}.png (${buf.length} bytes)`);
}
