/* ── clouds, each bank shaped by hand ──
 * Ten banks on one sheet, no two built alike: heaps, layers, veils, a heavy one on the horizon. All share one habit of real
 * winter clouds: the underside lies flat and quiet, only the top is alive. A cell keeps how thick the cloud is there and which
 * way its surface faces, so the light can come from the sun at noon and from the moon at night.
 * heap  [base, left, right, [[middle, height, half width], ...]]   lumps on a common floor, back to front
 * veil  [y, left, right, thickness, slope, how dense]              one long thin strand
 * [w, h, { heaps, veils }, x, y, how cloudy it has to be, cells per second] */
const BANKS = [
  // the heavy bank on the horizon, and a loose veil high up
  [430, 35, { heaps: [[23, 40, 392, [[96, 13, 44], [172, 19, 52], [262, 15, 60], [338, 9, 40], [134, 9, 30], [218, 10, 34], [300, 7, 30]]], [31, 4, 426, [[70, 7, 46], [196, 6, 70], [330, 8, 58]]]], veils: [[27, 380, 428, 2, 0, .5]] }, 250, 232, .44, .03],
  [200, 22, { veils: [[6, 30, 150, 3, -.02, .5], [10, 4, 118, 4, -.03, .6], [13, 78, 196, 3, -.03, .55], [17, 48, 128, 2, -.02, .42]] }, 380, 66, .50, .10],
  // a wide lid for grey days, and a middling bank with one shoulder
  [420, 46, { heaps: [[25, 60, 372, [[128, 14, 62], [226, 19, 72], [318, 11, 50]]], [35, 6, 300, [[74, 12, 54], [168, 9, 60], [248, 7, 40]]], [42, 150, 416, [[232, 9, 60], [336, 12, 56]]]] }, 330, 4, .62, .12],
  [180, 38, { heaps: [[30, 14, 168, [[58, 19, 22], [90, 15, 21], [36, 10, 16], [74, 12, 18], [122, 8, 24]]]], veils: [[34, 52, 150, 2, 0, .55]] }, 770, 112, .66, .08],
  // small heaps in a loose row, a tall one, a single small one
  [300, 32, { heaps: [[26, 4, 58, [[28, 13, 14], [40, 8, 11]]], [28, 84, 178, [[116, 15, 16], [138, 12, 15], [100, 8, 12], [126, 8, 14], [158, 5, 13]]], [27, 194, 240, [[210, 5, 12], [222, 7, 11], [231, 3, 9]]], [28, 250, 297, [[265, 6, 11], [277, 10, 11], [287, 4, 10]]]] }, 130, 205, .24, .045],
  [230, 46, { heaps: [[37, 16, 214, [[82, 25, 24], [118, 29, 26], [152, 20, 22], [52, 15, 20], [100, 19, 20], [136, 14, 19], [70, 12, 19], [180, 9, 20], [116, 9, 24]]]], veils: [[42, 60, 190, 2, 0, .6]] }, 190, 84, .42, .11],
  [98, 26, { heaps: [[21, 6, 92, [[36, 13, 14], [56, 10, 14], [22, 6, 10], [46, 7, 12], [74, 4, 12]]]] }, 640, 118, .18, .08],
  // flat layers low over the hills, long brushed ice clouds, layers half way up
  [260, 14, { veils: [[3, 60, 176, 2, 0, .55], [6, 8, 214, 4, 0, .78], [9, 92, 256, 3, 0, .7], [12, 30, 110, 2, 0, .5]] }, 420, 244, .10, .04],
  [280, 40, { veils: [[33, 6, 150, 2, -.13, .46], [30, 40, 214, 3, -.12, .56], [25, 92, 270, 2, -.10, .48], [35, 120, 232, 2, -.09, .40], [18, 170, 276, 1, -.08, .40]] }, 130, 22, .06, .09],
  [250, 30, { heaps: [[12, 74, 206, [[118, 7, 36], [160, 5, 30]]], [19, 10, 170, [[60, 6, 34], [112, 5, 36]]], [26, 60, 244, [[126, 5, 40], [194, 6, 36]]]] }, 560, 130, .30, .07]
]
const SHEET = [640, 256]
function bankSheet() {
  const [W, H] = SHEET, px = new Uint8Array(W * H * 4), slots = []; let seed = 20261; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const g = Float32Array.from({ length: 256 }, r), n = v => { const i = Math.floor(v), f = v - i; return g[i & 255] * (1 - f * f * (3 - 2 * f)) + g[(i + 1) & 255] * f * f * (3 - 2 * f) }
  let sx = 0, sy = 0, tall = 0
  for (const [w, h, { heaps = [], veils = [] }] of BANKS) {
    if (sx + w > W) { sx = 0; sy += tall + 1; tall = 0 } const x0 = sx, y0 = sy; sx += w + 1; tall = Math.max(tall, h); slots.push([x0, y0, w, h])
    const cell = (x, y, thick, gx, gy) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const o = ((y0 + y) * W + x0 + x) * 4; px[o] = thick * 255; px[o + 1] = 128 + gx * 127; px[o + 2] = 128 + gy * 127; px[o + 3] = 255 }
    const low = (x, wave) => n(x * .042 + wave) > .58 ? 1 : 0                              // the floor drops by one cell here and there, in long runs
    const strand = ([y, a, b, thick, slope, dense]) => { const wave = r() * 200; for (let x = a; x <= b; x++) { const u = (x - a) / (b - a), t = thick * Math.min(1, u * 5, (1 - u) * 2.6) * (.55 + .8 * n(x * .06 + wave)), Y = Math.round(y + (x - a) * slope) + (thick > 2 && u > .06 && u < .9 ? low(x, wave) : 0); for (let i = 0; i < Math.round(t); i++) cell(x, Y - i, dense - (i === Math.round(t) - 1 ? .14 : 0), 0, i === Math.round(t) - 1 ? .7 : 0) } }
    for (const [base, a, b, lumps] of heaps) {
      const wave = r() * 200, crown = new Int16Array(w).fill(base)
      strand([base, a, b, 4, 0, .62])                                                       // the floor they stand on runs out thin to both sides
      for (const [cx, up, half] of lumps) {
        const bump = r() * 200
        for (let x = Math.max(0, cx - half); x <= Math.min(w - 1, cx + half); x++) {
          const e = (x - cx) / (half + .5), dome = Math.pow(1 - Math.pow(Math.abs(e), 2.3), .46), top = Math.round(base - up * dome * (.88 + .16 * n(x * .15 + bump))), deep = base - top; crown[x] = Math.min(crown[x], top)
          const cap = Math.round(2 + up * (.20 + .16 * n(x * .09 + bump)) * dome), lit = top + cap + Math.round(deep * (.20 + .22 * n(x * .08 + wave)))
          for (let y = top; y <= base; y++) { const sun = y < top + cap; cell(x, y, sun ? 1 : up < 20 ? .88 : y < lit ? .82 : .74, sun ? -e * .6 : 0, sun ? .98 : y < lit ? .2 : 0) }      // a broad lit cap, a body, a shade: no outlines. By day thick cloud is the bright one, the sky's own blue makes its shade
        }
      }
      for (let x = a; x <= b; x++) { const deep = base - crown[x], dark = Math.round(Math.min(7, deep * .30) * (.7 + .6 * n(x * .07 + wave))); for (let y = base - dark + 1; y <= base + low(x, wave); y++) if (deep > 3) cell(x, y, .80 - Math.min(.07, deep * .0026), 0, -.2) }      // one shadow for all of them
    }
    veils.forEach(strand)
  }
  return { px, slots }
}
