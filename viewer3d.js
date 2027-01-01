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

  const out = new Float32Array(count * 8);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0, o = 0, base = 0; i < count; i++, o += 8, base += stride) {
    const x = floats[base + ix], y = floats[base + iy], z = floats[base + iz];
    out[o] = x;
    out[o + 1] = y;
    out[o + 2] = z;
    out[o + 3] = clamp01(0.5 + SH_C0 * floats[base + ir]);
    out[o + 4] = clamp01(0.5 + SH_C0 * floats[base + ig]);
    out[o + 5] = clamp01(0.5 + SH_C0 * floats[base + ib]);
    out[o + 6] = sigmoid(floats[base + io]);
    const s0 = Math.exp(floats[base + is0]);
    const s1 = Math.exp(floats[base + is1]);
    const s2 = Math.exp(floats[base + is2]);
    out[o + 7] = Math.max(s0, s1, s2);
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
  for (let o = 0; o < out.length; o += 8) {
    out[o] = (out[o] - cx) * inv;
    out[o + 1] = (out[o + 1] - cy) * inv;
    out[o + 2] = (out[o + 2] - cz) * inv;
    out[o + 7] *= inv;
  }
  return { count, data: out, radius };
}

function splatsToRenderData(splats) {
  const count = splats.count;
  const out = new Float32Array(count * 8);
  const p = splats.positions, sh = splats.sh, op = splats.opacity_logits, sc = splats.scales;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0, o = 0; i < count; i++, o += 8) {
    const b = i * 3;
    const x = p[b], y = p[b + 1], z = p[b + 2];
    out[o] = x; out[o + 1] = y; out[o + 2] = z;
    // sh stores coefficients per gaussian: [r,g,b, r,g,b, ...]
    out[o + 3] = clamp01(0.5 + SH_C0 * sh[b]);
    out[o + 4] = clamp01(0.5 + SH_C0 * sh[b + 1]);
    out[o + 5] = clamp01(0.5 + SH_C0 * sh[b + 2]);
    out[o + 6] = sigmoid(op[i]);
    out[o + 7] = Math.exp(Math.max(sc[b], sc[b + 1], sc[b + 2]));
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
  for (let o = 0; o < out.length; o += 8) {
    out[o] = (out[o] - cx) * inv;
    out[o + 1] = (out[o + 1] - cy) * inv;
    out[o + 2] = (out[o + 2] - cz) * inv;
    out[o + 7] *= inv;
  }
  return { count, data: out, radius };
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
  for (let p = 0; p < pts.length; p += stride) {
    const x = pts[p], y = pts[p + 1], z = pts[p + 2];
    const r = pts[p + 3], g = pts[p + 4], b = pts[p + 5];
    const opacity = pts[p + 6], gscale = pts[p + 7];
    const px = size * 0.5 + x * scale;
    const py = size * 0.5 - y * scale;
    // Perspective boost close to camera.
    const depth = 1.9 - z * 0.55;
    const rad = Math.min(9, Math.max(0.8, (gscale * scale * 1.5) / depth));
    const spread = Math.min(12, Math.max(1, Math.ceil(rad * 1.8)));
    const x0 = Math.max(0, Math.floor(px - spread));
    const x1 = Math.min(size - 1, Math.ceil(px + spread));
    const y0 = Math.max(0, Math.floor(py - spread));
    const y1 = Math.min(size - 1, Math.ceil(py + spread));
    const sigma = Math.max(0.55, rad * 0.72);
    const inv2s2 = 1 / (2 * sigma * sigma);
    const energy = opacity * 0.9;
    for (let yy = y0; yy <= y1; yy++) {
      const dy = yy + 0.5 - py;
      for (let xx = x0; xx <= x1; xx++) {
        const dx = xx + 0.5 - px;
        const w = Math.exp(-(dx * dx + dy * dy) * inv2s2) * energy;
        if (w < 0.002) continue;
        const idx = (yy * size + xx) * 4;
        pixels[idx] += r * w;
        pixels[idx + 1] += g * w;
        pixels[idx + 2] += b * w;
      }
    }
  }
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const out = image.data;
  for (let i = 0, n = size * size; i < n; i++) {
    const j = i * 4;
    // Filmic-ish tone map, keep the dark backdrop.
    out[j] = 255 * clamp01(1 - Math.exp(-pixels[j] * 1.9));
    out[j + 1] = 255 * clamp01(1 - Math.exp(-pixels[j + 1] * 1.9));
    out[j + 2] = 255 * clamp01(1 - Math.exp(-pixels[j + 2] * 1.9));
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
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aColor;
layout(location=2) in float aOpacity;
layout(location=3) in float aScale;
uniform float uYaw;
uniform float uPitch;
uniform float uDist;
uniform float uFov;
uniform float uAspect;
uniform float uHeight;
out vec4 vColor;
void main() {
  float cy = cos(uYaw), sy = sin(uYaw);
  float cp = cos(uPitch), sp = sin(uPitch);
  vec3 p = aPos;
  // yaw around Y
  p = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
  // pitch around X
  p = vec3(p.x, cp * p.y - sp * p.z, sp * p.y + cp * p.z);
  float w = max(0.05, uDist - p.z);
  vec2 xy = vec2((uFov / uAspect) * p.x, uFov * p.y) / w;
  gl_Position = vec4(xy, 0.0, 1.0);
  float px = aScale * uHeight * 0.5 * uFov / w;
  // Each Gaussian is a soft, overlapping splat, not a single pixel: size the
  // sprite to cover several standard deviations so nearby splats fuse into a
  // solid, coloured surface instead of sparse particles.
  gl_PointSize = clamp(px * 7.5, 2.5, 260.0);
  float fade = clamp(px * 3.0, 0.65, 1.0);
  float alpha = pow(clamp(aOpacity, 0.0, 1.0), 0.62) * fade;
  vColor = vec4(aColor * alpha, alpha);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 outColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float d = dot(p, p);
  if (d > 1.0) discard;
  float g = exp(-d * 3.2) * (1.0 - d);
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
      renderData = parseSplatPLY(source.buffer);
    } else if (source.url) {
      const res = await fetch(source.url, { signal: source.signal });
      if (!res.ok) throw new Error(`Could not load the 3D file (${res.status}).`);
      const buf = await res.arrayBuffer();
      if (disposed) return () => {};
      renderData = parseSplatPLY(buf);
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

  const program = makeProgram(gl);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, renderData.data, gl.STATIC_DRAW);
  const STRIDE = 8 * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE, 3 * 4);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, STRIDE, 6 * 4);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, STRIDE, 7 * 4);

  const loc = {
    yaw: gl.getUniformLocation(program, 'uYaw'),
    pitch: gl.getUniformLocation(program, 'uPitch'),
    dist: gl.getUniformLocation(program, 'uDist'),
    fov: gl.getUniformLocation(program, 'uFov'),
    aspect: gl.getUniformLocation(program, 'uAspect'),
    height: gl.getUniformLocation(program, 'uHeight'),
  };

  const state = {
    yaw: 0.45,
    pitch: -0.16,
    dist: 2.65,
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
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE, 12);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, STRIDE, 24);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, STRIDE, 28);
    gl.uniform1f(loc.yaw, state.yaw);
    gl.uniform1f(loc.pitch, state.pitch);
    gl.uniform1f(loc.dist, state.dist);
    gl.uniform1f(loc.fov, 1.65);
    gl.uniform1f(loc.aspect, w / Math.max(1, h));
    gl.uniform1f(loc.height, h);
    gl.drawArrays(gl.POINTS, 0, renderData.count);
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
    state.dist = Math.max(1.25, Math.min(6.5, state.dist * Math.exp(e.deltaY * 0.0012)));
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  resetBtn.addEventListener('click', () => {
    state.yaw = 0.45; state.pitch = -0.16; state.dist = 2.65;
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
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {}
  };
  return () => {
    disposed = true;
    cleanupGL();
  };
}
