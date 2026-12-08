import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/icons');
mkdirSync(outDir, { recursive: true });

// Minimalist ginger-and-white guinea pig assistant icon on matte Chistovik pine-teal (#0F766E).
// Designed for instant legibility at 16x16 browser tab favicon and 128x128 extension store size.
const svgSource = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" fill="none">
  <defs>
    <clipPath id="gp-head-clip">
      <path d="M64 25C84 25 99 42 102 65C105 88 89 104 64 104C39 104 23 88 26 65C29 42 44 25 64 25Z"/>
    </clipPath>
  </defs>
  <!-- Matte pine-teal Chistovik tile -->
  <rect x="6" y="6" width="116" height="116" rx="26" fill="#0F766E"/>
  <rect x="7.5" y="7.5" width="113" height="113" rx="24.5" stroke="#0B5D56" stroke-width="3"/>

  <!-- Signature droopy petal guinea pig ears (angled downward along cheeks) -->
  <ellipse cx="26" cy="59" rx="11.5" ry="17" transform="rotate(24 26 59)" fill="#C6652B"/>
  <ellipse cx="27" cy="61" rx="6.5" ry="10.5" transform="rotate(24 27 61)" fill="#A64E1E"/>
  <ellipse cx="102" cy="59" rx="11.5" ry="17" transform="rotate(-24 102 59)" fill="#C6652B"/>
  <ellipse cx="101" cy="61" rx="6.5" ry="10.5" transform="rotate(-24 101 61)" fill="#A64E1E"/>

  <!-- Plump pear-shaped cream-white guinea pig head/cheeks -->
  <path d="M64 25C84 25 99 42 102 65C105 88 89 104 64 104C39 104 23 88 26 65C29 42 44 25 64 25Z" fill="#FAF7F2"/>

  <!-- Classic ginger-and-white coat patches (leaving white blaze down center & cheeks) -->
  <g clip-path="url(#gp-head-clip)">
    <ellipse cx="32" cy="48" rx="26" ry="30" fill="#DE7E3C"/>
    <ellipse cx="96" cy="48" rx="26" ry="30" fill="#DE7E3C"/>
    <!-- Warm subtle shading at lower chin -->
    <ellipse cx="64" cy="106" rx="34" ry="10" fill="#EAE3D7"/>
  </g>

  <!-- Subtle dark outline around head for crispness -->
  <path d="M64 25C84 25 99 42 102 65C105 88 89 104 64 104C39 104 23 88 26 65C29 42 44 25 64 25Z" stroke="#111816" stroke-width="2.5" stroke-opacity="0.22"/>

  <!-- Expressive wide-set bead eyes -->
  <circle cx="45.5" cy="61" r="6.2" fill="#111816"/>
  <circle cx="43.6" cy="58.8" r="2.1" fill="#FFFFFF"/>
  <circle cx="82.5" cy="61" r="6.2" fill="#111816"/>
  <circle cx="80.6" cy="58.8" r="2.1" fill="#FFFFFF"/>

  <!-- Soft rosy cheek blushes -->
  <ellipse cx="37" cy="74" rx="5.5" ry="3.2" fill="#E89A8B" fill-opacity="0.45"/>
  <ellipse cx="91" cy="74" rx="5.5" ry="3.2" fill="#E89A8B" fill-opacity="0.45"/>

  <!-- Cute guinea pig pink nose & gentle Y-mouth -->
  <ellipse cx="64" cy="72.5" rx="6.2" ry="4.4" fill="#D97A73"/>
  <path d="M64 76.5V82.5M64 82.5C61.5 85 57.5 85 55.5 83M64 82.5C66.5 85 70.5 85 72.5 83" stroke="#3B2B26" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

writeFileSync(resolve(outDir, 'icon.svg'), svgSource, 'utf8');

// Pure-Node CRC32 & PNG encoder + 4x4 supersampled SDF rasterizer matching the exact SVG geometry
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
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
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

function sdEllipse(px, py, cx, cy, rx, ry, angleDeg = 0) {
  const dx = px - cx;
  const dy = py - cy;
  const rad = (-angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  const k0 = Math.hypot(lx / rx, ly / ry);
  if (k0 < 1e-6) return -Math.min(rx, ry);
  const k1 = Math.hypot(lx / (rx * rx), ly / (ry * ry));
  return (k0 * (k0 - 1)) / k1;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function smin(a, b, k) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return b * (1 - h) + a * h - k * h * (1 - h);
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

function rgb(hex, a = 1) {
  return [
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
    a,
  ];
}

function paintSdf(col, d, hex, maxAlpha = 1) {
  if (d >= 1.5) return col;
  const a = (1 - smoothstep(-0.75, 0.75, d)) * maxAlpha;
  return a > 0 ? blendOver(col, rgb(hex, a)) : col;
}

function sampleIcon(u, v) {
  const x = u * 128;
  const y = v * 128;
  const cx = x - 64;
  const cy = y - 64;

  // 1. Matte pine-teal Chistovik tile
  const dBox = sdRoundedBox(cx, cy, 58, 58, 26);
  let col = [0, 0, 0, 0];
  if (dBox < 1.5) {
    const alpha = 1 - smoothstep(-0.7, 0.7, dBox);
    col = rgb('#0F766E', alpha);
    const borderDist = Math.abs(dBox + 1.5) - 1.5;
    const borderA = (1 - smoothstep(-0.7, 0.7, borderDist)) * alpha;
    if (borderA > 0) col = blendOver(col, rgb('#0B5D56', borderA));
  }

  // 2. Signature droopy petal guinea pig ears (angled downward along cheeks)
  const dEarL = sdEllipse(x, y, 26, 59, 11.5, 17, 24);
  const dEarLIn = sdEllipse(x, y, 27, 61, 6.5, 10.5, 24);
  const dEarR = sdEllipse(x, y, 102, 59, 11.5, 17, -24);
  const dEarRIn = sdEllipse(x, y, 101, 61, 6.5, 10.5, -24);
  col = paintSdf(col, Math.min(dEarL, dEarR), '#C6652B');
  col = paintSdf(col, Math.min(dEarLIn, dEarRIn), '#A64E1E');

  // 3. Plump pear-shaped guinea pig head (slightly narrower crown + chubby lower cheeks)
  const dCrown = sdEllipse(x, y, 64, 58, 33, 33);
  const dCheeks = sdEllipse(x, y, 64, 75, 40, 29);
  const dHead = smin(dCrown, dCheeks, 14);
  col = paintSdf(col, dHead, '#FAF7F2');

  // 4. Ginger coat patches clipped inside head silhouette (white center blaze + cheeks!)
  if (dHead < 1.5) {
    const headMask = 1 - smoothstep(-0.75, 0.75, dHead);
    const dPatchL = sdEllipse(x, y, 32, 48, 26, 30);
    const dPatchR = sdEllipse(x, y, 96, 48, 26, 30);
    const dPatch = Math.min(dPatchL, dPatchR);
    col = paintSdf(col, dPatch, '#DE7E3C', headMask);

    const dChin = sdEllipse(x, y, 64, 106, 34, 10);
    col = paintSdf(col, dChin, '#EAE3D7', headMask);
  }

  // Subtle head rim
  col = paintSdf(col, Math.abs(dHead) - 1.2, '#111816', 0.2);

  // 5. Soft rosy cheek blushes
  const dBlush = Math.min(
    sdEllipse(x, y, 37, 74, 5.5, 3.2),
    sdEllipse(x, y, 91, 74, 5.5, 3.2)
  );
  col = paintSdf(col, dBlush, '#E89A8B', 0.45);

  // 6. Wide-set bead eyes + crisp catchlights
  const dEyeL = Math.hypot(x - 45.5, y - 61) - 6.2;
  const dEyeR = Math.hypot(x - 82.5, y - 61) - 6.2;
  col = paintSdf(col, Math.min(dEyeL, dEyeR), '#111816');

  const dGlintL = Math.hypot(x - 43.6, y - 58.8) - 2.1;
  const dGlintR = Math.hypot(x - 80.6, y - 58.8) - 2.1;
  col = paintSdf(col, Math.min(dGlintL, dGlintR), '#FFFFFF');

  // 7. Cute rosy nose & gentle Y-mouth
  const dNose = sdEllipse(x, y, 64, 72.5, 6.2, 4.4);
  col = paintSdf(col, dNose, '#D97A73');

  const dMouth = Math.min(
    sdSegment(x, y, 64, 76.5, 64, 82.5),
    sdSegment(x, y, 64, 82.5, 59.5, 84.5),
    sdSegment(x, y, 59.5, 84.5, 55.5, 83),
    sdSegment(x, y, 64, 82.5, 68.5, 84.5),
    sdSegment(x, y, 68.5, 84.5, 72.5, 83)
  ) - 1.6;
  col = paintSdf(col, dMouth, '#3B2B26');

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

console.log('[MakeSenseCheck] Сгенерированы иконки морской свинки: icon.svg, icon-16.png, icon-48.png, icon-128.png');
