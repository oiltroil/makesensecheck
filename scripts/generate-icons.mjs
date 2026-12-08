import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/icons');
mkdirSync(outDir, { recursive: true });

// Chistovik brand icon: matte pine-teal tile (#0F766E) with editorial brackets [ ]
// framing a crisp proofreading checkmark, legible at 16x16 on both light and dark toolbars.
const svgSource = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" fill="none">
  <rect x="8" y="8" width="112" height="112" rx="22" fill="#0F766E"/>
  <rect x="9.5" y="9.5" width="109" height="109" rx="20.5" stroke="#0B5D56" stroke-width="3"/>
  <path d="M39 34H28V94H39" stroke="#B8EBE2" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M89 34H100V94H89" stroke="#B8EBE2" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M44 66L58 80L85 48" stroke="#FFFFFF" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

writeFileSync(resolve(outDir, 'icon.svg'), svgSource, 'utf8');

// Pure-Node CRC32 & PNG encoder + 4x4 supersampled SDF rasterizer
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function blendOver(dst, src) {
  const sa = src[3];
  const da = dst[3];
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return [0, 0, 0, 0];
  return [
    (src[0] * sa + dst[0] * da * (1 - sa)) / outA,
    (src[1] * sa + dst[1] * da * (1 - sa)) / outA,
    (src[2] * sa + dst[2] * da * (1 - sa)) / outA,
    outA,
  ];
}

function sampleIcon(u, v) {
  const x = u * 128;
  const y = v * 128;
  const cx = x - 64;
  const cy = y - 64;

  // Matte pine-teal tile: half-size 56, corner radius 22
  const dBox = sdRoundedBox(cx, cy, 56, 56, 22);
  let col = [0, 0, 0, 0];

  if (dBox < 1.5) {
    const alpha = 1 - smoothstep(-0.7, 0.7, dBox);
    // Flat matte #0F766E
    col = [15 / 255, 118 / 255, 110 / 255, alpha];

    // Subtle crisp inner edge #0B5D56 for contrast on both light & dark chrome toolbars
    const borderDist = Math.abs(dBox + 1.5) - 1.5;
    const borderA = (1 - smoothstep(-0.7, 0.7, borderDist)) * alpha;
    if (borderA > 0) {
      col = blendOver(col, [11 / 255, 93 / 255, 86 / 255, borderA]);
    }
  }

  // Editorial brackets [ ] in #B8EBE2 (stroke radius 4.25)
  const dLeftBracket = Math.min(
    sdSegment(x, y, 39, 34, 28, 34),
    sdSegment(x, y, 28, 34, 28, 94),
    sdSegment(x, y, 28, 94, 39, 94)
  ) - 4.25;
  const dRightBracket = Math.min(
    sdSegment(x, y, 89, 34, 100, 34),
    sdSegment(x, y, 100, 34, 100, 94),
    sdSegment(x, y, 100, 94, 89, 94)
  ) - 4.25;
  const dBrackets = Math.min(dLeftBracket, dRightBracket);
  if (dBrackets < 1.5) {
    const brA = 1 - smoothstep(-0.75, 0.75, dBrackets);
    col = blendOver(col, [184 / 255, 235 / 255, 226 / 255, brA]);
  }

  // Proofreading checkmark centered inside brackets: (44,66 -> 58,80 -> 85,48), stroke radius 6.0
  const dCheck = Math.min(
    sdSegment(x, y, 44, 66, 58, 80),
    sdSegment(x, y, 58, 80, 85, 48)
  ) - 6.0;
  if (dCheck < 1.5) {
    const checkA = 1 - smoothstep(-0.75, 0.75, dCheck);
    col = blendOver(col, [1, 1, 1, checkA]);
  }

  return col;
}

function renderIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4; // 4x4 SSAA
  const invTotal = 1 / (samples * samples);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (px + (sx + 0.5) / samples) / size;
          const v = (py + (sy + 0.5) / samples) / size;
          const c = sampleIcon(u, v);
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }
      a *= invTotal;
      const idx = (py * size + px) * 4;
      if (a > 1e-5) {
        rgba[idx] = Math.round(clamp((r * invTotal) / a, 0, 1) * 255);
        rgba[idx + 1] = Math.round(clamp((g * invTotal) / a, 0, 1) * 255);
        rgba[idx + 2] = Math.round(clamp((b * invTotal) / a, 0, 1) * 255);
        rgba[idx + 3] = Math.round(clamp(a, 0, 1) * 255);
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }

  const png = encodePng(size, size, rgba);
  writeFileSync(resolve(outDir, `icon-${size}.png`), png);
}

for (const size of [16, 48, 128]) {
  renderIconPng(size);
}

console.log('[MakeSenseCheck] Сгенерированы иконки: icon.svg, icon-16.png, icon-48.png, icon-128.png');
