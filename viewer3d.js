// Lightweight 3D Gaussian splat viewer, PLY parser, poster renderer and FLiTo input preparation.

const SH_C0 = 0.28209479177387814;

function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/* ------------------------------------------------------------------ */
/* PLY parsing                                                         */
/* ------------------------------------------------------------------ */

function parsePlyHeader(buffer) {
  const bytes = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 1 << 16));
  let text = '';
  let end = -1;
  // Decode incrementally so multi-byte characters in comments cannot hide the marker.
  for (let i = 0; i < bytes.length; i++) {
    text += String.fromCharCode(bytes[i]);
    if (bytes[i] === 10 && /(^|\n)end_header\r?\n$/.test(text)) {
      end = i + 1;
      break;
    }
  }
  if (end < 0) throw new Error('Not a valid PLY file: missing end_header');
  let element = null;
  let count = 0;
  const props = [];
  let format = '';
  let otherData = false;
  for (const raw of text.slice(0, end).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('format ')) format = line.split(/\s+/)[1];
    else if (line.startsWith('element ')) {
      const [, name, n] = line.split(/\s+/);
      element = name;
      if (name === 'vertex') count = Number(n);
      else if (Number(n) > 0) otherData = true;
    } else if (line.startsWith('property ') && element === 'vertex') {
      const parts = line.split(/\s+/);
      if (parts[1] === 'list') throw new Error('Unsupported PLY: vertex list property');
      props.push(parts[2]);
    }
  }
  if (format !== 'binary_little_endian') throw new Error(`Unsupported PLY format: ${format || 'unknown'}`);
  if (otherData) throw new Error('Unsupported PLY: extra elements after vertex data');
  if (!Number.isInteger(count) || count <= 0) throw new Error('PLY has no vertices');
  return { end, count, props };
}

/**
 * Parse a binary little-endian Gaussian splat PLY into compact, normalized render data.
 * Returns { count, data: Float32Array(count * 8) with x,y,z,r,g,b,opacity,maxScale, radius }.
 */
export function parseSplatPLY(buffer) {
  const { end, count, props } = parsePlyHeader(buffer);
  const stride = props.length;
  const at = new Map(props.map((name, i) => [name, i]));
  const need = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2'];
  for (const key of need) {
    if (!at.has(key)) throw new Error(`PLY is missing the ${key} property`);
  }
  const byteLength = end + count * stride * 4;
  if (byteLength > buffer.byteLength) throw new Error('PLY file is truncated');
  const floats = end % 4 === 0
    ? new Float32Array(buffer, end, count * stride)
    : new Float32Array(buffer.slice(end, byteLength));
  const ix = at.get('x'), iy = at.get('y'), iz = at.get('z');
  const ir = at.get('f_dc_0'), ig = at.get('f_dc_1'), ib = at.get('f_dc_2');
  const io = at.get('opacity');
  const is0 = at.get('scale_0'), is1 = at.get('scale_1'), is2 = at.get('scale_2');
  const iq0 = at.get('rot_0'), iq1 = at.get('rot_1'), iq2 = at.get('rot_2'), iq3 = at.get('rot_3');
  const hasRot = iq0 !== undefined && iq1 !== undefined && iq2 !== undefined && iq3 !== undefined;

  const out = new Float32Array(count * 8);
  const attrs = new Float32Array(count * 14);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0, o = 0, a = 0, base = 0; i < count; i++, o += 8, a += 14, base += stride) {
    const x = floats[base + ix], y = floats[base + iy], z = floats[base + iz];
    const r = clamp01(0.5 + SH_C0 * floats[base + ir]);
    const g = clamp01(0.5 + SH_C0 * floats[base + ig]);
    const b = clamp01(0.5 + SH_C0 * floats[base + ib]);
    const op = sigmoid(floats[base + io]);
    const s0 = Math.exp(floats[base + is0]);
    const s1 = Math.exp(floats[base + is1]);
    const s2 = Math.exp(floats[base + is2]);
    out[o] = x; out[o + 1] = y; out[o + 2] = z;
    out[o + 3] = r; out[o + 4] = g; out[o + 5] = b;
    out[o + 6] = op;
    out[o + 7] = Math.max(s0, s1, s2);
    attrs[a] = x; attrs[a + 1] = y; attrs[a + 2] = z;
    attrs[a + 3] = r; attrs[a + 4] = g; attrs[a + 5] = b;
    attrs[a + 6] = op;
    attrs[a + 7] = s0; attrs[a + 8] = s1; attrs[a + 9] = s2;
    if (hasRot) {
      let qw = floats[base + iq0], qx = floats[base + iq1], qy = floats[base + iq2], qz = floats[base + iq3];
      const ql = Math.hypot(qw, qx, qy, qz);
      if (ql > 1e-8) { qw /= ql; qx /= ql; qy /= ql; qz /= ql; } else { qw = 1; qx = qy = qz = 0; }
      attrs[a + 10] = qx; attrs[a + 11] = qy; attrs[a + 12] = qz; attrs[a + 13] = qw;
    } else {
      attrs[a + 10] = 0; attrs[a + 11] = 0; attrs[a + 12] = 0; attrs[a + 13] = 1;
    }
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  // Center and scale the scene so positions fit in a unit-ish sphere.
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  let radius = 0;
  const step = Math.max(1, Math.floor(count / 20000));
  for (let i = 0; i < count; i += step) {
    const o = i * 8;
    const dx = out[o] - cx, dy = out[o + 1] - cy, dz = out[o + 2] - cz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > radius) radius = d;
  }
  if (!Number.isFinite(radius) || radius <= 0) radius = 1;
  const inv = 1 / radius;
  for (let o = 0, a = 0; o < out.length; o += 8, a += 14) {
    out[o] = (out[o] - cx) * inv;
    out[o + 1] = (out[o + 1] - cy) * inv;
    out[o + 2] = (out[o + 2] - cz) * inv;
    out[o + 7] *= inv;
    attrs[a] = (attrs[a] - cx) * inv;
    attrs[a + 1] = (attrs[a + 1] - cy) * inv;
    attrs[a + 2] = (attrs[a + 2] - cz) * inv;
    attrs[a + 7] *= inv; attrs[a + 8] *= inv; attrs[a + 9] *= inv;
  }
  return { count, data: out, attrs, radius };
}

function halfToFloat(h) {
  const sign = (h & 0x8000) ? -1 : 1;
  const exp = (h >> 10) & 0x1f;
  const frac = h & 0x3ff;
  if (exp === 0) return sign * Math.pow(2, -14) * (frac / 1024);
  if (exp === 31) return frac ? NaN : sign * Infinity;
  return sign * Math.pow(2, exp - 15) * (1 + frac / 1024);
}

/**
 * Parse the compact binary splat format used by the built-in 3D examples:
 * "GSPL", uint32 version, uint32 count, then 20 bytes per Gaussian
 * (position f16x3, colour u8x3, opacity u8, scale f16x3, rotation i8x4 xyzw).
 */
export function parseSplatBinary(buffer) {
  const dv = new DataView(buffer);
  if (dv.byteLength < 12 || dv.getUint32(0, true) !== 0x4c505347 || dv.getUint32(4, true) !== 1) {
    throw new Error('Not a valid compact splat file');
  }
  const count = dv.getUint32(8, true);
  if (count <= 0 || dv.byteLength < 12 + count * 20) throw new Error('Splat file is truncated');
  const out = new Float32Array(count * 8);
  const attrs = new Float32Array(count * 14);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0, o = 0, a = 0, off = 12; i < count; i++, o += 8, a += 14, off += 20) {
    const x = halfToFloat(dv.getUint16(off, true));
    const y = halfToFloat(dv.getUint16(off + 2, true));
    const z = halfToFloat(dv.getUint16(off + 4, true));
    const r = dv.getUint8(off + 6) / 255;
    const g = dv.getUint8(off + 7) / 255;
    const b = dv.getUint8(off + 8) / 255;
    const op = dv.getUint8(off + 9) / 255;
    const s0 = halfToFloat(dv.getUint16(off + 10, true));
    const s1 = halfToFloat(dv.getUint16(off + 12, true));
    const s2 = halfToFloat(dv.getUint16(off + 14, true));
    let qx = dv.getInt8(off + 16) / 127, qy = dv.getInt8(off + 17) / 127;
    let qz = dv.getInt8(off + 18) / 127, qw = dv.getInt8(off + 19) / 127;
    const ql = Math.hypot(qx, qy, qz, qw);
    if (ql > 1e-8) { qx /= ql; qy /= ql; qz /= ql; qw /= ql; } else { qx = qy = qz = 0; qw = 1; }
    out[o] = x; out[o + 1] = y; out[o + 2] = z;
    out[o + 3] = r; out[o + 4] = g; out[o + 5] = b; out[o + 6] = op;
    out[o + 7] = Math.max(s0, s1, s2);
    attrs[a] = x; attrs[a + 1] = y; attrs[a + 2] = z;
    attrs[a + 3] = r; attrs[a + 4] = g; attrs[a + 5] = b; attrs[a + 6] = op;
    attrs[a + 7] = s0; attrs[a + 8] = s1; attrs[a + 9] = s2;
    attrs[a + 10] = qx; attrs[a + 11] = qy; attrs[a + 12] = qz; attrs[a + 13] = qw;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  let radius = 0;
  const step = Math.max(1, Math.floor(count / 20000));
  for (let i = 0; i < count; i += step) {
    const o = i * 8;
    const dx = out[o] - cx, dy = out[o + 1] - cy, dz = out[o + 2] - cz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > radius) radius = d;
  }
  if (!Number.isFinite(radius) || radius <= 0) radius = 1;
  const inv = 1 / radius;
  for (let o = 0, a = 0; o < out.length; o += 8, a += 14) {
    out[o] = (out[o] - cx) * inv;
    out[o + 1] = (out[o + 1] - cy) * inv;
    out[o + 2] = (out[o + 2] - cz) * inv;
    out[o + 7] *= inv;
    attrs[a] = (attrs[a] - cx) * inv;
    attrs[a + 1] = (attrs[a + 1] - cy) * inv;
    attrs[a + 2] = (attrs[a + 2] - cz) * inv;
    attrs[a + 7] *= inv; attrs[a + 8] *= inv; attrs[a + 9] *= inv;
  }
  return { count, data: out, attrs, radius };
}

function parseSplatData(buffer) {
  if (buffer.byteLength >= 4) {
    const h = new Uint8Array(buffer, 0, 4);
    if (h[0] === 0x47 && h[1] === 0x53 && h[2] === 0x50 && h[3] === 0x4c) return parseSplatBinary(buffer);
  }
  return parseSplatPLY(buffer);
}

function splatsToRenderData(splats) {
  const count = splats.count;
  const out = new Float32Array(count * 8);
  const attrs = new Float32Array(count * 14);
  const p = splats.positions, sh = splats.sh, op = splats.opacity_logits, sc = splats.scales;
  const rot = splats.rotations;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0, o = 0, a = 0; i < count; i++, o += 8, a += 14) {
    const b = i * 3;
    const x = p[b], y = p[b + 1], z = p[b + 2];
    const r = clamp01(0.5 + SH_C0 * sh[b]);
    const g = clamp01(0.5 + SH_C0 * sh[b + 1]);
    const bl = clamp01(0.5 + SH_C0 * sh[b + 2]);
    const opacity = sigmoid(op[i]);
    const s0 = Math.exp(sc[b]), s1 = Math.exp(sc[b + 1]), s2 = Math.exp(sc[b + 2]);
    out[o] = x; out[o + 1] = y; out[o + 2] = z;
    // sh stores coefficients per gaussian: [r,g,b, r,g,b, ...]
    out[o + 3] = r; out[o + 4] = g; out[o + 5] = bl;
    out[o + 6] = opacity;
    out[o + 7] = Math.max(s0, s1, s2);
    attrs[a] = x; attrs[a + 1] = y; attrs[a + 2] = z;
    attrs[a + 3] = r; attrs[a + 4] = g; attrs[a + 5] = bl;
    attrs[a + 6] = opacity;
    attrs[a + 7] = s0; attrs[a + 8] = s1; attrs[a + 9] = s2;
    if (rot && rot.length >= count * 4) {
      const rb = i * 4;
      let qw = rot[rb], qx = rot[rb + 1], qy = rot[rb + 2], qz = rot[rb + 3];
      const ql = Math.hypot(qw, qx, qy, qz);
      if (ql > 1e-8) { qw /= ql; qx /= ql; qy /= ql; qz /= ql; } else { qw = 1; qx = qy = qz = 0; }
      attrs[a + 10] = qx; attrs[a + 11] = qy; attrs[a + 12] = qz; attrs[a + 13] = qw;
    } else {
      attrs[a + 10] = 0; attrs[a + 11] = 0; attrs[a + 12] = 0; attrs[a + 13] = 1;
    }
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  let radius = 0;
  const step = Math.max(1, Math.floor(count / 20000));
  for (let i = 0; i < count; i += step) {
    const o = i * 8;
    const dx = out[o] - cx, dy = out[o + 1] - cy, dz = out[o + 2] - cz;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > radius) radius = d;
  }
  if (!Number.isFinite(radius) || radius <= 0) radius = 1;
  const inv = 1 / radius;
  for (let o = 0, a = 0; o < out.length; o += 8, a += 14) {
    out[o] = (out[o] - cx) * inv;
    out[o + 1] = (out[o + 1] - cy) * inv;
    out[o + 2] = (out[o + 2] - cz) * inv;
    out[o + 7] *= inv;
    attrs[a] = (attrs[a] - cx) * inv;
    attrs[a + 1] = (attrs[a + 1] - cy) * inv;
    attrs[a + 2] = (attrs[a + 2] - cz) * inv;
    attrs[a + 7] *= inv; attrs[a + 8] *= inv; attrs[a + 9] *= inv;
  }
  return { count, data: out, attrs, radius };
}

/* ------------------------------------------------------------------ */
/* Poster rendering (CPU, works without WebGL)                         */
/* ------------------------------------------------------------------ */

function renderPosterToCanvas(renderData, canvas) {
  const size = canvas.width;
  const { count, data } = renderData;
  const pixels = new Float32Array(size * size * 4);
  // Dark studio backdrop.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dx = (x / size - 0.5), dy = (y / size - 0.5);
      const r = Math.sqrt(dx * dx + dy * dy);
      const v = 0.075 - r * 0.055;
      pixels[i] = v * 0.92; pixels[i + 1] = v * 0.98; pixels[i + 2] = v * 1.18;
    }
  }
  const yaw = 0.55, pitch = -0.28;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const scale = size * 0.44;
  const sampleStep = Math.max(1, Math.ceil(count / 60000));
  const pts = [];
  let minZ = Infinity, maxZ = -Infinity;
  // Rotate + collect, then draw back-to-front for cleaner compositing.
  for (let i = 0; i < count; i += sampleStep) {
    const o = i * 8;
    const x = data[o], y = data[o + 1], z = data[o + 2];
    const x1 = cy * x + sy * z;
    const z1 = -sy * x + cy * z;
    const y2 = cp * y - sp * z1;
    const z2 = sp * y + cp * z1;
    const opacity = data[o + 6];
    if (opacity < 0.01) continue;
    pts.push(x1, y2, z2, data[o + 3], data[o + 4], data[o + 5], opacity, data[o + 7]);
    if (z2 < minZ) minZ = z2;
    if (z2 > maxZ) maxZ = z2;
  }
  const stride = 8;
  const nPts = pts.length / stride;
  const order = new Uint32Array(nPts);
  for (let i = 0; i < nPts; i++) order[i] = i;
  order.sort((a, b) => pts[a * stride + 2] - pts[b * stride + 2]);
  for (let oi = 0; oi < nPts; oi++) {
    const p = order[oi] * stride;
    const x = pts[p], y = pts[p + 1], z = pts[p + 2];
    const r = pts[p + 3], g = pts[p + 4], b = pts[p + 5];
    const opacity = pts[p + 6], gscale = pts[p + 7];
    const px = size * 0.5 + x * scale;
    const py = size * 0.5 - y * scale;
    const depth = 1.9 - z * 0.55;
    const rad = Math.min(9, Math.max(0.8, (gscale * scale * 1.5) / depth));
    const spread = Math.min(12, Math.max(1, Math.ceil(rad * 1.8)));
    const x0 = Math.max(0, Math.floor(px - spread));
    const x1 = Math.min(size - 1, Math.ceil(px + spread));
    const y0 = Math.max(0, Math.floor(py - spread));
    const y1 = Math.min(size - 1, Math.ceil(py + spread));
    const sigma = Math.max(0.55, rad * 0.72);
    const inv2s2 = 1 / (2 * sigma * sigma);
    const energy = opacity * 1.8;
    for (let yy = y0; yy <= y1; yy++) {
      const dy = yy + 0.5 - py;
      for (let xx = x0; xx <= x1; xx++) {
        const dx = xx + 0.5 - px;
        const a = Math.min(0.98, Math.exp(-(dx * dx + dy * dy) * inv2s2) * energy);
        if (a < 0.002) continue;
        const idx = (yy * size + xx) * 4;
        const inv = 1 - a;
        pixels[idx] = r * a + pixels[idx] * inv;
        pixels[idx + 1] = g * a + pixels[idx + 1] * inv;
        pixels[idx + 2] = b * a + pixels[idx + 2] * inv;
      }
    }
  }
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const out = image.data;
  for (let i = 0, n = size * size; i < n; i++) {
    const j = i * 4;
    out[j] = 255 * clamp01(pixels[j]);
    out[j + 1] = 255 * clamp01(pixels[j + 1]);
    out[j + 2] = 255 * clamp01(pixels[j + 2]);
    out[j + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function posterDataFromSplats(splats) {
  return splatsToRenderData(splats);
}

export async function posterBlobFromSplats(splats, size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  renderPosterToCanvas(splatsToRenderData(splats), canvas);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

export async function posterBlobFromPLY(buffer, size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  renderPosterToCanvas(parseSplatPLY(buffer), canvas);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

/* ------------------------------------------------------------------ */
/* Input preparation: RGBA with alpha, automatic plain-bg removal      */
/* ------------------------------------------------------------------ */

function removePlainBackground(data, width, height) {
  const total = width * height;
  let sr = 0, sg = 0, sb = 0, n = 0;
  const addBorder = (x, y) => {
    const i = (y * width + x) * 4;
    sr += data[i]; sg += data[i + 1]; sb += data[i + 2]; n++;
  };
  for (let x = 0; x < width; x++) { addBorder(x, 0); addBorder(x, height - 1); }
  for (let y = 1; y < height - 1; y++) { addBorder(0, y); addBorder(width - 1, y); }
  const br = sr / n, bg = sg / n, bb = sb / n;

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0, tail = 0;
  const distToBg = (i) => {
    const o = i * 4;
    const dr = data[o] - br, dg = data[o + 1] - bg, db = data[o + 2] - bb;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };
  const seed = (i) => {
    if (visited[i]) return;
    if (distToBg(i) > 105) return;
    visited[i] = 1;
    queue[tail++] = i;
  };
  for (let x = 0; x < width; x++) { seed(x); seed((height - 1) * width + x); }
  for (let y = 1; y < height - 1; y++) { seed(y * width); seed(y * width + width - 1); }

  while (head < tail) {
    const i = queue[head++];
    const x = i % width, y = (i - x) / width;
    const o = i * 4;
    const tryPush = (j) => {
      if (visited[j]) return;
      const p = j * 4;
      const dLocal = Math.abs(data[p] - data[o]) + Math.abs(data[p + 1] - data[o + 1]) + Math.abs(data[p + 2] - data[o + 2]);
      const dGlobal = distToBg(j);
      if (dGlobal < 92 || (dLocal < 46 && dGlobal < 150)) {
        visited[j] = 1;
        queue[tail++] = j;
      }
    };
    if (x > 0) tryPush(i - 1);
    if (x < width - 1) tryPush(i + 1);
    if (y > 0) tryPush(i - width);
    if (y < height - 1) tryPush(i + width);
  }

  let removed = 0;
  const distMap = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    if (visited[i]) {
      data[o + 3] = 0;
      removed++;
    } else {
      distMap[i] = distToBg(i);
    }
  }
  // Feather the pixels touching the removed background.
  const feather = new Uint8Array(total);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (visited[i]) continue;
      let edge = false;
      if (x > 0 && visited[i - 1]) edge = true;
      else if (x < width - 1 && visited[i + 1]) edge = true;
      else if (y > 0 && visited[i - width]) edge = true;
      else if (y < height - 1 && visited[i + width]) edge = true;
      if (edge) feather[i] = 1;
    }
  }
  for (let i = 0; i < total; i++) {
    if (!feather[i]) continue;
    const o = i * 4;
    const d = distMap[i];
    const a = clamp01((d - 62) / 55);
    if (a < 0.98) data[o + 3] = Math.round(data[o + 3] * a);
  }
  return removed;
}

/**
 * Turn any picture into FLiTo's transparent RGBA input. Existing transparency (a PNG or WebP
 * with an alpha channel) is kept; opaque pictures get a plain-background removal pass.
 * Returns { image: ImageData, blob: Blob (transparent PNG), removed: boolean }.
 */
export async function prepareFlitoInput(blob) {
  const bitmap = await createImageBitmap(blob);
  const width = bitmap.width, height = bitmap.height;
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot prepare pictures for 3D generation.');
  // White underlay so transparent pixels keep sensible edge colors, then read back RGBA.
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const total = width * height;
  let transparent = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) transparent++;
  let removed = false;
  if (transparent < total * 0.01) {
    removePlainBackground(data, width, height);
    removed = true;
  }
  let foreground = 0, sumA = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 204) foreground++;
    sumA += data[i];
  }
  if (!foreground) {
    throw new Error('Could not separate one object from that picture. Try a transparent PNG or an object on a plain background.');
  }
  if (removed && sumA / (total * 255) > 0.985) {
    throw new Error('The background could not be separated. Use a transparent PNG or a picture of one object on a plain background.');
  }
  ctx.putImageData(image, 0, 0);
  const out = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the prepared picture.'))), 'image/png');
  });
  return { image, blob: out, removed };
}

/* ------------------------------------------------------------------ */
/* WebGL2 viewer                                                       */
/* ------------------------------------------------------------------ */

const VERT = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uData;
uniform int uTexWidth;
uniform float uYaw;
uniform float uPitch;
uniform float uDist;
uniform float uFov;
uniform float uViewW;
uniform float uViewH;
in uint aIndex;
out vec2 vLocal;
out vec4 vColor;

vec4 fetchTexel(int i) {
  int y = i / uTexWidth;
  int x = i - y * uTexWidth;
  return texelFetch(uData, ivec2(x, y), 0);
}

void main() {
  int base = int(aIndex) * 4;
  vec4 t0 = fetchTexel(base);
  vec4 t1 = fetchTexel(base + 1);
  vec4 t2 = fetchTexel(base + 2);
  vec4 quat = fetchTexel(base + 3);
  vec3 p = t0.xyz;
  float opacity = clamp(t0.w, 0.0, 1.0);
  vec3 color = t1.rgb;
  vec3 sc = t2.xyz;

  float cy = cos(uYaw), sy = sin(uYaw);
  float cp = cos(uPitch), sp = sin(uPitch);
  mat3 Rview = mat3(
    cy, sp * sy, -cp * sy,
    0.0, cp, sp,
    sy, -sp * cy, cp * cy
  );
  vec3 q = Rview * p;
  float w = uDist - q.z;
  if (w <= 0.12 || opacity < 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vLocal = vec2(0.0);
    vColor = vec4(0.0);
    return;
  }

  float qx = quat.x, qy = quat.y, qz = quat.z, qw = quat.w;
  mat3 Rq = mat3(
    1.0 - 2.0 * (qy * qy + qz * qz), 2.0 * (qx * qy + qz * qw), 2.0 * (qx * qz - qy * qw),
    2.0 * (qx * qy - qz * qw), 1.0 - 2.0 * (qx * qx + qz * qz), 2.0 * (qy * qz + qx * qw),
    2.0 * (qx * qz + qy * qw), 2.0 * (qy * qz - qx * qw), 1.0 - 2.0 * (qx * qx + qy * qy)
  );
  mat3 M = Rq * mat3(sc.x, 0.0, 0.0, 0.0, sc.y, 0.0, 0.0, 0.0, sc.z);
  mat3 Sigma = M * transpose(M);
  mat3 S = Rview * Sigma * transpose(Rview);

  float focal = 0.5 * uViewH / tan(uFov * 0.5);
  float invw = 1.0 / w;
  float fx = focal * invw;
  float jx = focal * q.x * invw * invw;
  float jy = focal * q.y * invw * invw;
  vec3 j0 = vec3(fx, 0.0, jx);
  vec3 j1 = vec3(0.0, fx, jy);
  float c00 = dot(j0, S * j0) + 0.3;
  float c01 = dot(j0, S * j1);
  float c11 = dot(j1, S * j1) + 0.3;
  float mid = 0.5 * (c00 + c11);
  float det = max(0.0, c00 * c11 - c01 * c01);
  float disc = sqrt(max(0.0, mid * mid - det));
  float l1 = mid + disc;
  float l2 = max(0.0, mid - disc);
  vec2 e1;
  if (abs(c01) > 1e-8) e1 = normalize(vec2(c01, l1 - c00));
  else e1 = c00 >= c11 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec2 e2 = vec2(-e1.y, e1.x);
  float s1 = sqrt(l1);
  float s2 = sqrt(l2);
  float limit = max(uViewW, uViewH) * 0.55;
  float r1 = min(3.0 * s1, limit);
  float r2 = min(3.0 * s2, limit);
  float cx = (gl_VertexID & 1) == 1 ? 1.0 : -1.0;
  float cyv = (gl_VertexID & 2) != 0 ? 1.0 : -1.0;
  vec2 corner = vec2(cx, cyv);
  vec2 centerPx = vec2(focal * q.x * invw, focal * q.y * invw);
  vec2 offsetPx = e1 * (cx * r1) + e2 * (cyv * r2);
  vec2 invView = 2.0 / vec2(uViewW, uViewH);
  gl_Position = vec4((centerPx + offsetPx) * invView, 0.0, 1.0);
  vLocal = corner * vec2(r1 / max(1e-4, s1), r2 / max(1e-4, s2));
  float alpha = pow(opacity, 0.85);
  vColor = vec4(color * alpha, alpha);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec4 vColor;
out vec4 outColor;
void main() {
  float r2 = dot(vLocal, vLocal);
  if (r2 > 9.0) discard;
  float g = exp(-0.5 * r2);
  outColor = vec4(vColor.rgb * g, vColor.a * g);
}`;

function makeProgram(gl) {
  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(sh) || 'shader compile failed';
      gl.deleteShader(sh);
      throw new Error(message);
    }
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(prog) || 'program link failed';
    gl.deleteProgram(prog);
    throw new Error(message);
  }
  return prog;
}

function deriveAttrs(data, count) {
  const attrs = new Float32Array(count * 14);
  for (let i = 0, o = 0, a = 0; i < count; i++, o += 8, a += 14) {
    attrs[a] = data[o]; attrs[a + 1] = data[o + 1]; attrs[a + 2] = data[o + 2];
    attrs[a + 3] = data[o + 3]; attrs[a + 4] = data[o + 4]; attrs[a + 5] = data[o + 5];
    attrs[a + 6] = data[o + 6];
    attrs[a + 7] = data[o + 7]; attrs[a + 8] = data[o + 7]; attrs[a + 9] = data[o + 7];
    attrs[a + 10] = 0; attrs[a + 11] = 0; attrs[a + 12] = 0; attrs[a + 13] = 1;
  }
  return attrs;
}

function buildViewerDom(host, posterUrl) {
  const root = document.createElement('div');
  root.className = 'splat-viewer';
  root.innerHTML = `
    <canvas class="splat-canvas" aria-label="3D Gaussian splat viewer"></canvas>
    <img class="splat-poster" alt="" hidden>
    <div class="splat-status" role="status">Loading 3D…</div>
    <div class="splat-hint" aria-hidden="true">Drag to rotate · Scroll to zoom</div>
    <div class="splat-tools">
      <button type="button" data-splat="reset" title="Reset view">Reset view</button>
      <button type="button" data-splat="spin" title="Toggle auto-rotate" aria-pressed="true">Auto-rotate</button>
    </div>`;
  const poster = root.querySelector('.splat-poster');
  if (posterUrl) {
    poster.src = posterUrl;
    poster.hidden = false;
  }
  host.replaceChildren(root);
  return root;
}

/**
 * Mount an interactive 3D viewer in `host`.
 * `source` is { url } (HTTP or object URL) or { data } (render data from parseSplatPLY).
 * Returns a promise resolving to a cleanup function.
 */
export async function mountViewer3D(host, source = {}) {
  let disposed = false;
  let cleanupGL = () => {};
  const root = buildViewerDom(host, source.posterUrl || null);
  const observer = new MutationObserver(() => {
    if (!root.isConnected) {
      disposed = true;
      observer.disconnect();
      cleanupGL();
    }
  });
  observer.observe(host, { childList: true });

  let renderData;
  try {
    if (source.data) {
      renderData = source.data;
    } else if (source.buffer) {
      renderData = parseSplatData(source.buffer);
    } else if (source.url) {
      const res = await fetch(source.url, { signal: source.signal });
      if (!res.ok) throw new Error(`Could not load the 3D file (${res.status}).`);
      const buf = await res.arrayBuffer();
      if (disposed) return () => {};
      renderData = parseSplatData(buf);
    } else {
      throw new Error('No 3D data supplied.');
    }
  } catch (error) {
    if (disposed) return () => {};
    root.classList.add('is-error');
    root.querySelector('.splat-status').textContent = error?.message || 'Could not load this 3D file.';
    return () => observer.disconnect();
  }
  if (disposed || !root.isConnected) {
    disposed = true;
    observer.disconnect();
    return () => {};
  }

  const status = root.querySelector('.splat-status');
  const canvas = root.querySelector('.splat-canvas');
  const posterEl = root.querySelector('.splat-poster');
  const spinBtn = root.querySelector('[data-splat="spin"]');
  const resetBtn = root.querySelector('[data-splat="reset"]');
  const countLabel = `${renderData.count.toLocaleString()} Gaussians`;

  let gl = null;
  try {
    gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
  } catch {}
  if (!gl) {
    // Fallback: a static shaded 2D poster drawn from the same data.
    canvas.width = canvas.height = 768;
    const c2d = canvas.getContext('2d');
    const helper = document.createElement('canvas');
    helper.width = helper.height = 768;
    renderPosterToCanvas(renderData, helper);
    c2d.drawImage(helper, 0, 0);
    root.classList.add('is-fallback');
    status.textContent = '';
    status.hidden = true;
    root.querySelector('.splat-hint').textContent = `${countLabel} · WebGL 2 is unavailable for interactive viewing`;
    root.querySelector('.splat-tools').hidden = true;
    posterEl.hidden = true;
    return () => observer.disconnect();
  }

  const count = renderData.count;
  const attrs = renderData.attrs ?? deriveAttrs(renderData.data, count);
  const program = makeProgram(gl);

  // Pack position, colour, opacity, scale and rotation into an RGBA32F data texture.
  const texWidth = 1024;
  const texHeight = Math.ceil((count * 4) / texWidth);
  const texData = new Float32Array(texWidth * texHeight * 4);
  for (let i = 0; i < count; i++) {
    const s = i * 14, d = i * 16;
    texData[d] = attrs[s]; texData[d + 1] = attrs[s + 1]; texData[d + 2] = attrs[s + 2]; texData[d + 3] = attrs[s + 6];
    texData[d + 4] = attrs[s + 3]; texData[d + 5] = attrs[s + 4]; texData[d + 6] = attrs[s + 5]; texData[d + 7] = 0;
    texData[d + 8] = attrs[s + 7]; texData[d + 9] = attrs[s + 8]; texData[d + 10] = attrs[s + 9]; texData[d + 11] = 0;
    texData[d + 12] = attrs[s + 10]; texData[d + 13] = attrs[s + 11]; texData[d + 14] = attrs[s + 12]; texData[d + 15] = attrs[s + 13];
  }
  const dataTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, dataTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, texWidth, texHeight, 0, gl.RGBA, gl.FLOAT, texData);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, count * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0);
  gl.vertexAttribDivisor(0, 1);

  const loc = {
    data: gl.getUniformLocation(program, 'uData'),
    texWidth: gl.getUniformLocation(program, 'uTexWidth'),
    yaw: gl.getUniformLocation(program, 'uYaw'),
    pitch: gl.getUniformLocation(program, 'uPitch'),
    dist: gl.getUniformLocation(program, 'uDist'),
    fov: gl.getUniformLocation(program, 'uFov'),
    viewW: gl.getUniformLocation(program, 'uViewW'),
    viewH: gl.getUniformLocation(program, 'uViewH'),
  };

  // Counting-sort splats back-to-front every frame with a fixed number of buckets.
  const BUCKETS = 1024;
  const sorted = new Uint32Array(count);
  const depths = new Float32Array(count);
  const bucketOf = new Uint16Array(count);
  const bucketCount = new Uint32Array(BUCKETS);
  const bucketCursor = new Uint32Array(BUCKETS);
  const sortSplats = (yaw, pitch, dist) => {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const r20 = -cp * sy, r21 = sp, r22 = cp * cy;
    let minW = Infinity, maxW = -Infinity;
    for (let i = 0; i < count; i++) {
      const a = i * 14;
      const w = dist - (r20 * attrs[a] + r21 * attrs[a + 1] + r22 * attrs[a + 2]);
      depths[i] = w;
      if (w < minW) minW = w;
      if (w > maxW) maxW = w;
    }
    const range = maxW - minW || 1;
    bucketCount.fill(0);
    for (let i = 0; i < count; i++) {
      let b = ((maxW - depths[i]) / range * BUCKETS) | 0;
      if (b >= BUCKETS) b = BUCKETS - 1;
      if (b < 0) b = 0;
      bucketOf[i] = b;
      bucketCount[b]++;
    }
    let sum = 0;
    for (let b = 0; b < BUCKETS; b++) {
      bucketCursor[b] = sum;
      sum += bucketCount[b];
    }
    for (let i = 0; i < count; i++) {
      const b = bucketOf[i];
      sorted[bucketCursor[b]++] = i;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, indexBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, sorted);
  };

  const state = {
    yaw: 0.45,
    pitch: -0.16,
    dist: 1.9,
    spin: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    dragging: false,
  };
  spinBtn.setAttribute('aria-pressed', String(state.spin));
  spinBtn.textContent = state.spin ? 'Pause spin' : 'Auto-rotate';
  const setSpin = () => {
    spinBtn.setAttribute('aria-pressed', String(state.spin));
    spinBtn.textContent = state.spin ? 'Pause spin' : 'Auto-rotate';
  };

  const resize = () => {
    const rect = root.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(root);
  resize();

  let raf = 0;
  let last = performance.now();
  let ready = false;
  const draw = (now) => {
    if (disposed || !root.isConnected) {
      disposed = true;
      cleanupGL();
      return;
    }
    resize();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (state.spin && !state.dragging) state.yaw += dt * 0.45;
    const w = canvas.width, h = canvas.height;
    sortSplats(state.yaw, state.pitch, state.dist);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dataTex);
    gl.uniform1i(loc.data, 0);
    gl.uniform1i(loc.texWidth, texWidth);
    gl.uniform1f(loc.yaw, state.yaw);
    gl.uniform1f(loc.pitch, state.pitch);
    gl.uniform1f(loc.dist, state.dist);
    gl.uniform1f(loc.fov, 1.65);
    gl.uniform1f(loc.viewW, w);
    gl.uniform1f(loc.viewH, h);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    if (!ready) {
      ready = true;
      status.hidden = true;
      posterEl.hidden = true;
      root.classList.add('is-ready');
    }
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);

  // Pointer controls
  let px = 0, py = 0;
  const onDown = (e) => {
    state.dragging = true;
    px = e.clientX; py = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
    root.classList.add('is-dragging');
  };
  const onMove = (e) => {
    if (!state.dragging) return;
    const dx = e.clientX - px, dy = e.clientY - py;
    px = e.clientX; py = e.clientY;
    state.yaw += dx * 0.008;
    state.pitch = Math.max(-1.35, Math.min(1.35, state.pitch + dy * 0.008));
  };
  const onUp = (e) => {
    state.dragging = false;
    root.classList.remove('is-dragging');
    try { canvas.releasePointerCapture?.(e.pointerId); } catch {}
  };
  const onWheel = (e) => {
    e.preventDefault();
    state.dist = Math.max(0.9, Math.min(6.0, state.dist * Math.exp(e.deltaY * 0.0012)));
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  resetBtn.addEventListener('click', () => {
    state.yaw = 0.45; state.pitch = -0.16; state.dist = 1.9;
  });
  spinBtn.addEventListener('click', () => {
    state.spin = !state.spin;
    setSpin();
  });

  const onLost = (e) => {
    e.preventDefault();
    status.hidden = false;
    status.textContent = '3D view paused. Reload the page to continue.';
  };
  canvas.addEventListener('webglcontextlost', onLost);

  cleanupGL = () => {
    cancelAnimationFrame(raf);
    resizeObserver.disconnect();
    observer.disconnect();
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('webglcontextlost', onLost);
    try {
      gl.deleteBuffer(indexBuffer);
      gl.deleteVertexArray(vao);
      gl.deleteTexture(dataTex);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {}
  };
  return () => {
    disposed = true;
    cleanupGL();
  };
}
