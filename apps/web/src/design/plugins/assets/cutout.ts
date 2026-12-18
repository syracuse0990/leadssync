type RGB = [number, number, number]
export function toHex([r, g, b]: RGB) {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
}

export function edgeSample({ data, width: w, height: h }: ImageData) {
  const histogram = new Map<number, number[]>()
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4
    if (data[i + 3] < 128) return
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2]
    const key = ((r >> 4) << 8) + ((g >> 4) << 4) + (b >> 4)
    const v = histogram.get(key) ?? [0, 0, 0, 0]
    v[0] += r
    v[1] += g
    v[2] += b
    v[3]++
    histogram.set(key, v)
  }
  for (let x = 0; x < w; x++) {
    add(x, 0)
    add(x, h - 1)
  }
  for (let y = 1; y < h - 1; y++) {
    add(0, y)
    add(w - 1, y)
  }
  const best = [...histogram.values()].sort((a, b) => b[3] - a[3])[0]
  if (!best) return '#ffffff'
  return toHex(best.slice(0, 3).map((v) => Math.round(v / best[3])) as RGB)
}

// Work on a fresh canvas readback. Only edge-connected pixels are removed
// by default, preserving similar colors enclosed by the subject.
export function keyColor(
  { width: w, height: h, data }: ImageData,
  hex: string,
  tolerance: number,
  edgesOnly: boolean,
) {
  const color = parseInt(hex.slice(1), 16)
  const r = color >> 16,
    g = (color >> 8) & 255,
    b = color & 255
  const falloff = tolerance === 0 ? 0 : 12
  const upper = (tolerance + falloff) ** 2
  const lower = tolerance ** 2
  const n = w * h
  const seen = edgesOnly ? new Uint8Array(n) : null
  const queue = edgesOnly ? new Uint32Array(n) : null
  let length = 0
  let removed = 0
  function test(index: number) {
    if (seen) {
      if (seen[index]) return
      seen[index] = 1
    }
    const i = index * 4
    const alpha = data[i + 3]
    if (alpha) {
      const d = (data[i] - r) ** 2 + (data[i + 1] - g) ** 2 + (data[i + 2] - b) ** 2
      if (d > upper) return
      const keep = d <= lower ? 0 : (Math.sqrt(d) - tolerance) / falloff
      data[i + 3] = alpha * keep
      if (data[i + 3] === alpha) return
      removed++
    }
    if (queue) queue[length++] = index
  }
  if (queue) {
    for (let x = 0; x < w; x++) {
      test(x)
      test(n - w + x)
    }
    for (let p = w; p < n - w; p += w) {
      test(p)
      test(p + w - 1)
    }
    for (let i = 0; i < length; i++) {
      const p = queue[i]
      if (p % w > 0) test(p - 1)
      if (p % w < w - 1) test(p + 1)
      if (p >= w) test(p - w)
      if (p < n - w) test(p + w)
    }
  } else {
    for (let p = 0; p < n; p++) test(p)
  }
  return removed
}
