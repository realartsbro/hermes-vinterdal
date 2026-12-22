'use strict'
/* The hour as a palette. The drawing stores tones and materials, never colours: a cell is "snow, tone 12,
 * a little lamp light" and the sun decides what that looks like. One table per hour, mixed in OKLab. */
const RAMPS = (() => {
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), row = s => s.split(' ').map(hex)
  const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, gam = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055
  const lab = c => { const [r, g, b] = c.map(lin), l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b); return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s] }
  const rgb = ([L, a, b]) => { const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(v => gam(Math.max(0, Math.min(1, v)))) }
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), labs = s => row(s).map(lab)
  const along = (stops, t) => { const s = Math.max(0, Math.min(.99999, t)) * (stops.length - 1), i = Math.floor(s); return mix(stops[i], stops[i + 1], s - i) }

  // sun altitude | snow from shade to light | sky from top to horizon | glow round the sun | how much the lamps still matter | colour left in things
  const HOURS = [
    [-13, labs('#070b1c #12214a #2a4678 #5a80b3 #a3c1dd #e8f2f7'), labs('#04060f #070c20 #0b1533 #102349 #18345f #214a74'), lab(hex('#24406e')), 1, .42],
    [-7, labs('#0a0f2c #1f2c5e #46609e #8297ca #bcc6e6 #eef0f8'), labs('#0a1030 #131d4c #23326c #42508c #7a739f #b08fa4'), lab(hex('#d0879a')), .94, .52],
    [-1.5, labs('#151534 #37396e #675f98 #a184ac #e2b0b2 #ffe4cc'), labs('#1d2558 #3a3f7c #6a5a94 #a87598 #e2958c #ffc08a'), lab(hex('#ffb070')), .78, .82],
    [4, labs('#1f2846 #455b8c #788fb8 #b2b8ce #ecd3c0 #fff3da'), labs('#4a6ea6 #6d8dba #98a9c8 #c9bfc8 #f0d0b4 #ffe2ae'), lab(hex('#ffdf9c')), .56, .95],
    [12, labs('#26394f #4c7095 #7da2c1 #b0ccdd #dceaf0 #fffdf5'), labs('#3d7db8 #5b97ca #83b3d8 #abcde3 #cde1ec #e4ecee'), lab(hex('#fdf6e2')), .40, 1]]
  // A winter evening one can still read dark words on: the light mode after sunset. Pale blue snow, a high mauve sky, lamps that count again.
  const PALE = [0, labs('#3a4a76 #6276a6 #8ea3ca #b6c6e0 #d8e3f0 #f7f9fc'), labs('#7388ba #8b9ecb #a5b4d8 #bfc9e3 #d8dbed #efe4ea'), lab(hex('#f2dbe2')), .74, .86]
  // what things look like at noon: needle, wood, stone, fur, red paint
  const NOON = HOURS[4][1], STUFF = [null, '#0f1c1a #1c3129 #31503d #587862 #90aa8c #c9d8c4', '#16100f #2e221c #54402e #83664a #b69877 #e2cfb0', '#1a1e25 #333a44 #59626e #858e99 #b3bac1 #e2e5e7', '#2a0f08 #5e260f #a34616 #d96f27 #f3a258 #fde4bd', '#28090c #5a1317 #98221f #c73a30 #e47461 #f8cab2'].map(s => s && labs(s))
  const GLOW = labs('#170a10 #4c1c14 #97431a #dd8230 #f8bd5c #fff1c4')
  const WARM_SNOW = labs('#2c3062 #54427a #8d5880 #c46d6c #e8915a #f6b264 #fbcb7e #fedc9a #ffeabc'), WARM_WOOD = labs('#140c18 #331519 #5c2618 #8c421b #bb6424 #dd8c37 #f2b45a #fbd68c #ffecbe')
  const snowAt = (stops, q) => along(stops, q / 14)
  const cache = new Map()
  return (alt, eve = 0) => {
    const late = Math.round(Math.max(0, Math.min(1, eve)) * 40) / 40, key = Math.round(alt * 20) + late * 1e5; if (cache.has(key)) return cache.get(key)
    let i = 0; while (i < HOURS.length - 2 && alt > HOURS[i + 1][0]) i++
    const a = HOURS[i], b = HOURS[i + 1], k = Math.max(0, Math.min(1, (alt - a[0]) / (b[0] - a[0]))), both = n => a[n].map((c, j) => mix(mix(c, b[n][j], k), PALE[n][j], late)), num = n => (a[n] + (b[n] - a[n]) * k) * (1 - late) + PALE[n] * late
    const snow = both(1), sky = both(2), lamp = num(4), hue = num(5), low = sky[4]
    const lut = new Uint8Array(135 * 10 * 4), land = []
    for (let m = 0; m < 10; m++) for (let q = 0; q < 15; q++) {
      const lit = snowAt(snow, q), noon = snowAt(NOON, q); let base
      if (m === 0) base = lit
      else if (m < 6) { const own = along(STUFF[m], q / 14), vivid = m > 3, keep = vivid ? Math.max(hue, m === 5 ? .62 : .84) : hue, cast = vivid ? .35 : .8, dim = Math.min(1.1, lit[0] / Math.max(.05, noon[0]) * (vivid ? 1.14 : 1)); base = [Math.min(1, own[0] * dim * (m === 1 ? .97 : 1.03)), own[1] * keep + (lit[1] - noon[1]) * cast, own[2] * keep + (lit[2] - noon[2]) * cast] }
      else if (m === 6) base = along(GLOW, q / 14)
      else if (m === 7) base = mix(lit, sky[1], .35)
      else if (m === 9) base = q < 9 ? mix(low, mix(snowAt(snow, 1.2), [snowAt(snow, 1)[0] * .98, -.022, -.075], .8), .16 + q / 8 * (.66 - .30 * Math.max(0, Math.min(1, 1 - (lamp - .40) / .38)))) : mix(snowAt(snow, 4 + (q - 9) * 1.5), low, .30)
      else base = sky[0]
      if (m === 0) land.push(rgb(base))
      for (let w = 0; w < 9; w++) {
        let c = base
        if (w && m !== 6 && m !== 8) {
          const soft = m === 0 || m === 7, hot = (soft ? WARM_SNOW : WARM_WOOD)[w], own = q / 14, tint = m === 1 ? [0, -.03, .01] : m === 5 ? [0, .05, .01] : m === 4 ? [.03, .02, .02] : [0, 0, 0]
          const L = hot[0] * (soft ? .66 + .028 * w + (.36 - .026 * w) * own : .50 + .95 * Math.min(1, own * 1.7)), over = Math.min(1, (soft ? [0, .42, .74, .92, 1][w] ?? 1 : [0, .5, .85, 1][w] ?? 1)) * (soft ? Math.min(1, lamp ** 1.9 * 1.02) : Math.min(1, lamp * 1.02))
          const wish = mix(base, [Math.min(1, L), hot[1] + tint[1], hot[2] + tint[2]], over); c = [Math.max(wish[0], base[0]), wish[1], wish[2]]
          if (L < base[0]) c = mix(base, [base[0], wish[1], wish[2]], .55 * lamp ** 1.6)
        }
        const v = rgb(c), o = (m * 135 + w * 15 + q) * 4; lut[o] = Math.round(v[0] * 255); lut[o + 1] = Math.round(v[1] * 255); lut[o + 2] = Math.round(v[2] * 255); lut[o + 3] = 255
      }
    }
    const out = { land, sky: sky.map(rgb), glow: rgb(mix(mix(a[3], b[3], k), PALE[3], late)), lut, lamp, dark: 1 - Math.max(0, Math.min(1, (alt + 12) / 8)), day: 1 - (lamp - .40) / .60 }
    if (cache.size > 40) cache.clear(); cache.set(key, out); return out
  }
})()
