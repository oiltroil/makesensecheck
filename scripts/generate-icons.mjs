import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/icons');
mkdirSync(outDir, { recursive: true });

// Minimalist SVG brand icon: rounded squircle with high-contrast border
// and stylized sense-checkmark + clarity dot, legible on both light & dark themes.
const svgSource = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" fill="none">
  <defs>
    <linearGradient id="msc-bg" x1="12" y1="8" x2="116" y2="120" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#2563EB"/>
      <stop offset="55%" stop-color="#4F46E5"/>
      <stop offset="100%" stop-color="#7C3AED"/>
    </linearGradient>
    <linearGradient id="msc-sheen" x1="20" y1="10" x2="108" y2="96" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="6" y="6" width="116" height="116" rx="28" fill="url(#msc-bg)"/>
  <rect x="8" y="8" width="112" height="112" rx="26" stroke="#FFFFFF" stroke-opacity="0.28" stroke-width="4"/>
  <rect x="10" y="10" width="108" height="54" rx="24" fill="url(#msc-sheen)"/>
  <!-- Stylized M/Sense checkmark -->
  <path d="M31 66.5L52.5 87.5L97 41" stroke="#FFFFFF" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
  <!-- Meaning spark dot -->
  <circle cx="96" cy="86" r="8.5" fill="#34D399"/>
  <circle cx="96" cy="86" r="8.5" stroke="#FFFFFF" stroke-width="2.5" stroke-opacity="0.85"/>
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
  // Coordinates in 0..128 design space
  const x = u * 128;
  const y = v * 128;
  const cx = x - 64;
  const cy = y - 64;

  // Base rounded square: half-size 58, corner radius 28
  const dBox = sdRoundedBox(cx, cy, 58, 58, 28);
  let col = [0, 0, 0, 0];

  if (dBox < 1.5) {
    const alpha = 1 - smoothstep(-0.7, 0.7, dBox);
    const t = clamp(((x - 12) * 0.65 + (y - 8) * 0.75) / 145, 0, 1);
    // Gradient: #2563EB -> #4F46E5 -> #7C3AED
    let r, g, b;
    if (t < 0.55) {
      const k = t / 0.55;
      r = 37 + (79 - 37) * k;
      g = 99 + (70 - 99) * k;
      b = 235 + (229 - 235) * k;
    } else {
      const k = (t - 0.55) / 0.45;
      r = 79 + (124 - 79) * k;
      g = 70 + (58 - 70) * k;
      b = 229 + (237 - 229) * k;
    }
    col = [r / 255, g / 255, b / 255, alpha];

    // Subtle top sheen
    if (y < 68) {
      const sheenA = clamp((1 - y / 68) * 0.22, 0, 0.22) * alpha;
      col = blendOver(col, [1, 1, 1, sheenA]);
    }

    // Light crisp inner border for dark/light toolbar contrast
    const borderDist = Math.abs(dBox + 3.2) - 1.8;
    const borderA = (1 - smoothstep(-0.7, 0.7, borderDist)) * 0.32 * alpha;
    if (borderA > 0) {
      col = blendOver(col, [1, 1, 1, borderA]);
    }
  }

  // Stylized bold white checkmark (31,66.5 -> 52.5,87.5 -> 97,41), radius 6.6
  const dSeg1 = sdSegment(x, y, 31, 66.5, 52.5, 87.5);
  const dSeg2 = sdSegment(x, y, 52.5, 87.5, 97, 41);
  const dCheck = Math.min(dSeg1, dSeg2) - 6.7;
  if (dCheck < 1.5) {
    const checkA = 1 - smoothstep(-0.75, 0.75, dCheck);
    col = blendOver(col, [1, 1, 1, checkA]);
  }

  // Clarity emerald accent dot at (96, 86), radius 8.8
  const dDot = Math.hypot(x - 96, y - 86) - 8.8;
  if (dDot < 2.2) {
    const rimA = 1 - smoothstep(-0.7, 0.7, dDot - 1.5);
    col = blendOver(col, [1, 1, 1, rimA * 0.9]);
    const dotA = 1 - smoothstep(-0.7, 0.7, dDot);
    col = blendOver(col, [52 / 255, 211 / 255, 153 / 255, dotA]);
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
