// Draw a default pose at import time for the instant stage poster and part picker.
export function boundsOf(layers) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const layer of layers)
    for (let i = 0; i < layer.neutral.length; i += 2) {
      const x = layer.neutral[i],
        y = layer.neutral[i + 1];
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  return [left, top, right, bottom];
}

export function rasterPreview(layers, all, tex, width, height, rect) {
  const output = Buffer.alloc(width * height * 4);
  const [left, top, right, bottom] = rect,
    scale = Math.min(width / (right - left), height / (bottom - top));
  const tx = (width - (right - left) * scale) / 2 - left * scale,
    ty = (height - (bottom - top) * scale) / 2 - top * scale;
  const maskIds = new Set(layers.flatMap((p) => p.masks));
  const masks = new Map();
  function raster(layer) {
    const source = tex.get(layer.asset),
      positions = layer.neutral,
      uv = layer.origUV;
    const im = Buffer.alloc(width * height * 4);
    for (let t = 0; t < layer.tris.length; t += 3) {
      const i = layer.tris[t] * 2,
        j = layer.tris[t + 1] * 2,
        k = layer.tris[t + 2] * 2;
      const x0 = positions[i] * scale + tx,
        y0 = positions[i + 1] * scale + ty;
      const x1 = positions[j] * scale + tx,
        y1 = positions[j + 1] * scale + ty;
      const x2 = positions[k] * scale + tx,
        y2 = positions[k + 1] * scale + ty;
      const ax = x1 - x0,
        ay = y1 - y0,
        bx = x2 - x0,
        by = y2 - y0,
        det = ax * by - ay * bx;
      if (Math.abs(det) < 1e-7) continue;
      const xMin = Math.max(0, Math.floor(Math.min(x0, x1, x2))),
        xMax = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
      const yMin = Math.max(0, Math.floor(Math.min(y0, y1, y2))),
        yMax = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
      for (let y = yMin; y <= yMax; y++)
        for (let x = xMin; x <= xMax; x++) {
          const dx = x + 0.5 - x0,
            dy = y + 0.5 - y0,
            b = (dx * by - dy * bx) / det,
            c = (dy * ax - dx * ay) / det,
            a = 1 - b - c;
          if (a < 0 || b < 0 || c < 0) continue;
          const u = a * uv[i] + b * uv[j] + c * uv[k],
            v = a * uv[i + 1] + b * uv[j + 1] + c * uv[k + 1];
          const sx = Math.max(0, Math.min(source.width - 1, Math.floor(u * source.width)));
          const sy = Math.max(0, Math.min(source.height - 1, Math.floor(v * source.height)));
          const p = (sy * source.width + sx) * 4,
            q = (y * width + x) * 4;
          im[q] = source.pixels[p];
          im[q + 1] = source.pixels[p + 1];
          im[q + 2] = source.pixels[p + 2];
          im[q + 3] = source.pixels[p + 3];
        }
    }
    return im;
  }
  for (const id of maskIds) if (all.has(id)) masks.set(id, raster(all.get(id)));
  for (const layer of layers) {
    const src = masks.get(layer.id) || raster(layer);
    for (let i = 0; i < src.length; i += 4) {
      let a = (src[i + 3] / 255) * layer.opacity;
      if (layer.masks.length) {
        let mask = 0;
        for (const id of layer.masks) mask = Math.max(mask, (masks.get(id)?.[i + 3] || 0) / 255);
        a *= mask;
      }
      if (!a) continue;
      const d = output[i + 3] / 255,
        combined = a + d * (1 - a);
      for (let ch = 0; ch < 3; ch++) {
        const color =
          layer.blend === 'multiply' ? src[i + ch] * (1 - d + (d * output[i + ch]) / 255) : src[i + ch];
        output[i + ch] = (color * a + output[i + ch] * d * (1 - a)) / combined;
      }
      output[i + 3] = Math.round(combined * 255);
    }
  }
  return output;
}

export function thumbnailRect(slot, layers) {
  let [x, y, r, b] = boundsOf(layers);
  if (slot === 'body') b = y + (b - y) * 0.58;
  if (slot === 'hair') b = Math.min(b, y + 950);
  const cx = (x + r) / 2,
    cy = (y + b) / 2,
    span = Math.max((r - x) / 1.72, b - y, 4) * 1.14;
  return [cx - span * 0.86, cy - span / 2, cx + span * 0.86, cy + span / 2];
}
