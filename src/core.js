/* ───────────────────────── the scene, self-contained: it runs in a worker ─────────────────────────
 * Everything is computed on a small raster (about 640 x 360 cells) and then enlarged by a whole
 * number, so it is exactly as sharp on any screen and costs next to nothing. */
function skyCore(canvas, cfg, tell) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' })
  if (!gl) return null
  let over = false; canvas.addEventListener('webglcontextlost', () => { if (over) return; over = true; cfg.held = true; halt(); tell({ lost: true }) })
  const raw = () => (performance.timeOrigin + performance.now() - cfg.epoch) / 1000
  // The clock of the scene stands still while no picture is drawn, so whoever was on his way goes on from where he stood.
  const pause = { away: 0, at: null, beat: raw(), long: false }, now = () => (pause.at ?? raw()) - pause.away
  const goOn = () => { const r = raw(), gap = r - (pause.at ?? pause.beat); if (pause.at !== null || gap > 1.5) { pause.away += Math.max(0, gap - .03); pause.long ||= gap > 7200 } pause.at = null; pause.beat = r }
  const AW = 960, AH = 420, HEARTH = [574, 311], ANCHOR = 632, ROOF = 218, LAMPS = 352      // the drawing, and what must stay in view: the chimney below the greeting, the lamps above the message box
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, rand = (a, b) => a + Math.random() * (b - a), mixf = (a, b, t) => a + (b - a) * t, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }

  /* ── the drawing: two sheets, tones and matter. worn = the drawing with footprints, art = with everybody in it ── */
  const paper = new OffscreenCanvas(AW, AH * 2).getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })
  paper.drawImage(cfg.art, 0, 0); cfg.art.close?.(); cfg.art = null
  const half = AW * AH * 4, all = paper.getImageData(0, 0, AW, AH * 2).data
  const sheet = () => [new Uint8Array(all.slice(0, half)), new Uint8Array(all.slice(half))]
  const clean = sheet(), worn = sheet(), art = sheet(), dirt = []
  const at = (x, y) => (y * AW + x) * 4
  const write = (to, cells) => { for (const [x, y, a, b, w, m, r] of cells) { if (x < 0 || x >= AW || y < 0 || y >= AH) continue; const i = at(x, y), far = to[1][i] > 99 ? 100 : 0; to[0][i] = clamp(a, 0, 14) * 17; to[0][i + 1] = clamp(b, 0, 14) * 17; to[0][i + 2] = w * 28; to[1][i] = m * 10 + far; to[1][i + 1] = r * 255; if (m !== 7) to[1][i + 2] = 0 } }
  const bounds = cells => { let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; for (const c of cells) { x0 = Math.min(x0, c[0]); y0 = Math.min(y0, c[1]); x1 = Math.max(x1, c[0]); y1 = Math.max(y1, c[1]) } return [Math.max(0, x0), Math.max(0, y0), Math.min(AW - 1, x1), Math.min(AH - 1, y1)] }
  const wipe = ([x0, y0, x1, y1]) => { for (let y = y0; y <= y1; y++) for (let s = 0; s < 2; s++) { const i = at(x0, y); art[s].set(worn[s].subarray(i, at(x1, y) + 4), i) } }
  const on = {}                                                                 // who is standing where right now
  const RANK = { world: -1, man: 1, rest: 2, tale: 3 }                                      // drawn over whoever lives here, in this order
  const put = (name, cells) => {
    const had = on[name]; if (had) { wipe(had.box); dirt.push(had.box) } delete on[name]; let now_ = null
    if (cells?.length) { const box = bounds(cells); now_ = on[name] = { cells, box }; dirt.push(box) }
    const own = RANK[name] || 0, met = Object.keys(on).filter(k => k !== name && (had && hits(on[k].box, had.box) || now_ && (RANK[k] || 0) !== own && hits(on[k].box, now_.box))).sort((a, b) => (RANK[a] || 0) - (RANK[b] || 0))
    for (const k of met) if ((RANK[k] || 0) < own) write(art, on[k].cells)
    if (now_) write(art, now_.cells)
    for (const k of met) if ((RANK[k] || 0) >= own) write(art, on[k].cells)
  }
  const hits = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

  const FULL = `#version 300 es
  layout(location=0) in vec2 aPos; void main() { gl_Position = vec4(aPos, 0., 1.); }`
  const DOT_V = `#version 300 es
  layout(location=0) in vec4 aDot; layout(location=1) in vec4 aInk; uniform vec2 uGrid; out vec4 vInk;
  void main() { vInk = aInk; gl_PointSize = aDot.z; vec2 at = floor(aDot.xy) + aDot.z * .5; gl_Position = vec4(at.x / uGrid.x * 2. - 1., 1. - at.y / uGrid.y * 2., 0., 1.); }`
  const DOT_F = `#version 300 es
  precision highp float; in vec4 vInk; out vec4 o; void main() { o = vec4(vInk.rgb * vInk.a, vInk.a); }`
  // Falling snow lives on the graphics card: a flake is four random numbers, where it is follows from how far everything has
  // fallen and drifted. Three kinds: powder of one cell, flakes, and the big ones that turn over as they sink. Depth is tone.
  const FLAKE_V = `#version 300 es
  precision highp float; layout(location=0) in vec4 aDot; layout(location=1) in vec4 aInk; uniform vec2 uGrid; uniform float uTime, uFell, uBlown, uSwing, uFall, uBase; uniform vec3 uHow, uCold; uniform vec4 uHush, uLines; uniform float uSoft, uCell; uniform vec4 uBeam[34]; uniform vec3 uTone[34]; uniform int uBeams;
  out vec4 vInk; flat out int vKind; flat out vec3 vPart;      // how far it is on its way to the next cell, and how many cells wide
  void main() {
    vPart = vec3(0., 0., 1.); float z = aDot.z, kind = aInk.x, how = kind < .5 ? uHow.x : kind < 1.5 ? uHow.y : uHow.z, there = smoothstep(0., .08, how - aDot.w * 1.08); gl_Position = vec4(2.); gl_PointSize = 1.; vInk = vec4(0.); vKind = 0; if (there <= 0.) return;
    float span = uGrid.y + 24., wide = uGrid.x + 60., down = aDot.y + uFell * mix(4.5, 17., z) * (kind < .5 ? .9 : kind < 1.5 ? 1. : .74) / span, lap = floor(down);
    float x = mod(fract(aDot.x + lap * .618034) * wide + uBlown * (.35 + z) + uSwing * (1.5 + 5.5 * z) * (kind < .5 ? .7 : 1.) * sin(uTime * aInk.y + aInk.z), wide) - 30., y = fract(down) * span - 12.; vec2 p = floor(vec2(x, y));
    float I = uBase * (.26 + 1.15 * z * z + (kind > 1.5 ? .22 : 0.)); vec3 c = uCold * I; for (int i = 0; i < uBeams; i++) { vec2 v = p - uBeam[i].xy; float d = dot(v, v) * uBeam[i].z; if (d < 4.) { float q = uBeam[i].w * exp(-d) * (.45 + .6 * z); I += q; c += uTone[i] * q; } }
    float a = min(1., floor(I * 1.15 * 6. + .5) / 6.) * floor(there * 4. + .5) / 4. * uFall * (kind < .5 ? 1. : 1.12);
    if (uSoft > .01) { vec2 w = abs(p - uHush.xy) / uHush.zw; a *= 1. - uSoft * floor((1. - smoothstep(.62, 1.05, max(w.x, w.y))) * 4. + .5) / 4.; } // behind the greeting they fall more quietly
    if (uLines.w > .01) { float out_ = max(max(uLines.x - p.x, p.x - uLines.y), p.y - uLines.z), in_ = 1. - floor(smoothstep(0., 22., out_) * 4. + .5) / 4.; a = mix(a, kind > 1.5 ? 0. : min(a * .55, .20), uLines.w * in_); }      // behind a conversation only faint powder: a bright flake beside a letter reads as a full stop
    if (a < .07) return;
    float size = kind < .5 ? 1. : kind < 1.5 ? (z > .62 ? 2. : 1.) : z > .45 ? 3. : 2.; vInk = vec4(c / I, min(a, 1.)); vKind = size < 1.5 ? 0 : (size < 2.5 ? 10 : 20) + int(mod(floor(uTime * (1.1 + aInk.y) + aInk.z * 3.), 4.));
    vPart = vec3(smoothstep(.28, .72, fract(x)), fract(y), size); gl_PointSize = (size + 1.) * uCell; vec2 at = p + (size + 1.) * .5; gl_Position = vec4(at.x / uGrid.x * 2. - 1., 1. - at.y / uGrid.y * 2., 0., 1.);
  }`
  const FLAKE_F = `#version 300 es
  precision highp float; in vec4 vInk; flat in int vKind; flat in vec3 vPart; out vec4 o;
  // the drawing of a flake, one number for each of its cells
  float flake(ivec2 c) {
    int n = int(vPart.z), turn = vKind % 10; if (c.x < 0 || c.y < 0 || c.x >= n || c.y >= n) return 0.;
    if (vKind >= 20) {      // a lump of crystals, never a neat cross: four views of it as it turns over, lit from the upper left
      float s[36] = float[36](.34, .72, 0., .84, 1., .36, 0., .46, 0.,   0., .78, .22, .24, 1., 0., 0., .62, .30,   0., .32, 0., .88, 1., .30, .50, .70, 0.,   0., .70, .44, .30, 1., .74, 0., .26, 0.);
      return s[turn * 9 + c.y * 3 + c.x];
    }
    if (vKind >= 10) return turn == 0 ? (c.y == 0 ? 1. : .28) : turn == 1 ? (c.x == c.y ? .92 : .24) : turn == 2 ? (c.x == 0 ? 1. : .28) : (c.x != c.y ? .92 : .24);
    return 1.;
  }
  void main() {
    // Every flake stays on the grid, but one cell hands it over to the next instead of letting it jump: a slow one would stand still for a
    // third of a second and then leap. The shares add up to the same light for the eye, so nothing twinkles on the way.
    ivec2 c = ivec2(gl_PointCoord * (vPart.z + 1.)); vec2 to = pow(vPart.xy, vec2(.62)), from = pow(1. - vPart.xy, vec2(.62));
    float a = vInk.a * min(1., (flake(c) * from.x + flake(c - ivec2(1, 0)) * to.x) * from.y + (flake(c - ivec2(0, 1)) * from.x + flake(c - ivec2(1, 1)) * to.x) * to.y);
    if (a < .02) discard; o = vec4(vInk.rgb * a, a);
  }`
  const LAST = `#version 300 es
  precision highp float; precision highp int;
  uniform sampler2D uTex; uniform float uCell, uDim, uEmber, uPale, uBar; uniform ivec2 uGrid; uniform float uHigh; uniform vec3 uVeil; out vec4 o;
  void main() { ivec2 c = ivec2(int(gl_FragCoord.x / uCell), int((uHigh - gl_FragCoord.y) / uCell)); vec3 v = texelFetch(uTex, ivec2(min(c.x, uGrid.x - 1), uGrid.y - 1 - min(c.y, uGrid.y - 1)), 0).rgb; float ember = clamp((v.r - v.b) * 1.7 - .25, 0., 1.); 
    float y = float(c.y) / float(uGrid.y), d = mix(uDim, uEmber, ember), text_ = pow(clamp((1. - d) / .6, 0., 1.), 1.8), L = dot(v, vec3(.2126, .7152, .0722));
    if (uPale > .5) d *= mix(1., mix(.58, 1., smoothstep(.10, .62, L)), text_); d = min(1., d * (1. + .42 * ember)); if (uPale > .5) { float X = float(c.x), Y = float(c.y), edge = Y + 5. * sin(X * .0113 + Y * .16) + 3. * sin(X * .0271 - Y * .23 + 2.) + 1.4 * sin(X * .067 + Y * .31); d *= 1. - floor((1. - smoothstep(.35, 2.1, edge / uBar)) * 5. + .5) / 5. * .34; }      // the names in the title bar: a light veil, in steps like the sky
    vec3 w = mix(uVeil, v, d); if (uPale < .5) { float s = 1. / (1. + text_ * 4.2 * max(0., dot(w, vec3(.2126, .7152, .0722)) - .10)); w *= s * mix(vec3(1.), mix(vec3(.70, .95, 1.42), vec3(1.), s), 1. - ember); }      // what is held back turns blue, not brown
    o = vec4(w, 1.); }`      // behind words the picture steps back, its brightest spots most of all; below the last line it returns; what glows always keeps a little more

  const build = (v, f) => {
    const p = gl.createProgram()
    for (const [t, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error('shader: ' + gl.getShaderInfoLog(s)); gl.attachShader(p, s) }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('link: ' + gl.getProgramInfoLog(p))
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n) }
    return { p, u }
  }
  const scene = build(FULL, SCENE_F), breeze = build(FULL, WIND_F), dots = build(DOT_V, DOT_F), flakes = build(FLAKE_V, FLAKE_F), last_ = build(FULL, LAST)
  const tex = (unit, filter, wrap) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap); return t }
  const sheets = [0, 4].map((unit, s) => { const t = tex(unit, gl.NEAREST, gl.CLAMP_TO_EDGE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, AW, AH, 0, gl.RGBA, gl.UNSIGNED_BYTE, art[s]); return t })
  const lutTex = tex(5, gl.NEAREST, gl.CLAMP_TO_EDGE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 135, 10, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  const send = () => {                                                          // only the corner that changed goes to the graphics card
    if (!dirt.length) return
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, AW)
    for (const [x0, y0, x1, y1] of dirt) sheets.forEach((t, s) => { gl.activeTexture(gl.TEXTURE0 + (s ? 4 : 0)); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0); gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1, gl.RGBA, gl.UNSIGNED_BYTE, art[s]) })
    for (const p of [gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS]) gl.pixelStorei(p, 0)
    dirt.length = 0; lastScene = -1
  }
  { // tiling smooth noise, two independent channels
    const n = 256, px = new Uint8Array(n * n * 4)
    for (let ch = 0; ch < 2; ch++) {
      const sum = new Float32Array(n * n); let amp = .5, seed = 11 + ch * 97; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
      for (let cells = 5; cells <= 80; cells *= 2, amp *= .5) {
        const g = Float32Array.from({ length: cells * cells }, r)
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const fx = x / n * cells, fy = y / n * cells, i = fx | 0, j = fy | 0; let u = fx - i, v = fy - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const i1 = (i + 1) % cells, j1 = (j + 1) % cells; sum[y * n + x] += amp * ((g[j * cells + i] * (1 - u) + g[j * cells + i1] * u) * (1 - v) + (g[j1 * cells + i] * (1 - u) + g[j1 * cells + i1] * u) * v) }
      }
      for (let i = 0; i < n * n; i++) px[i * 4 + ch] = clamp(((sum[i] / .97 - .5) * 1.7 + .5) * 255, 0, 255)
    }
    tex(1, gl.LINEAR, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, px)
  }
  const drawn = bankSheet(); tex(6, gl.NEAREST, gl.CLAMP_TO_EDGE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, SHEET[0], SHEET[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, drawn.px)
  const slots = new Float32Array(drawn.slots.flat()), banks = new Float32Array(BANKS.length * 4)
  const flat = gl.createVertexArray(); gl.bindVertexArray(flat); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  const cloud = gl.createVertexArray(), ink = gl.createBuffer(); gl.bindVertexArray(cloud); gl.bindBuffer(gl.ARRAY_BUFFER, ink); for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16) }
  const still = tex(2, gl.NEAREST, gl.CLAMP_TO_EDGE), moving = tex(3, gl.NEAREST, gl.CLAMP_TO_EDGE), fA = gl.createFramebuffer(), fB = gl.createFramebuffer(), wood = tex(7, gl.NEAREST, gl.CLAMP_TO_EDGE), fW = gl.createFramebuffer(), done_ = tex(9, gl.NEAREST, gl.CLAMP_TO_EDGE), fC = gl.createFramebuffer(); gl.activeTexture(gl.TEXTURE7); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 555, 311, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindFramebuffer(gl.FRAMEBUFFER, fW); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, wood, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null)

  /* ── state ── */
  let W = 1, H = 1, dpr = 1, k = 3, cols = 1, rows = 1, ox = 0, oy = 0, timer = 0, last = 0, lastScene = -1, build_ = cfg.still ? 9 : cfg.again ? 3.2 : 0
  const live = { edge: 1, low: 0, mist: 0, dim: -1, fall: 0, work: 0, load: .1, fire: 0, lamp: cfg.still || cfg.again ? 1 : 0, alt: null, sky: cfg.still ? 500 : 500 + Date.now() / 1e3 % 90000, kick: 0, side: null, left: null, right: 0, ox: null, oy: null, shine: 0, gloom: 0, cloud: .4 }
  const want = { dim: 1, fall: 1, run: 1, work: 0, load: .1, fire: 0, steps: 0, floor: .85, words: null, talk: 0, pale: 0, eve: 0, right: 0, pace: 1, alt: -30, moon: [.5, .2, .5, 0], sun: [.5, 0, 0], side: 0, shine: .8, gloom: 0, hour: 12, owl: 0, fox: 0, lit: 0, left: 0, cloud: .4, veil: [.036, .047, .078] }
  let ramp = RAMPS(-30), rampKey = '', stars = [0, 0]
  const ink3 = (m, q, w = 0) => { const o = (m * 135 + clamp(w | 0, 0, 8) * 15 + clamp(Math.round(q), 0, 14)) * 4, l = ramp.lut; return [l[o] / 255, l[o + 1] / 255, l[o + 2] / 255] }
  const air = { fine: .4, mid: .1, big: 0, speed: 1, wind: 1, swing: 1, thick: 0 }, aloft = { fell: 40, blown: 0 }      // what the sky does right now, on its way to want.air
  const gust = t => { const a = Math.sin(t * .071 + 2) * Math.sin(t * .0313) * Math.sin(t * .19 + .7), squall = Math.max(0, air.wind - 1.2) * (.20 + .16 * Math.sin(t * .83) * Math.sin(t * .31 + 1)); return clamp((a * 2.6 - .35) * Math.min(1.25, .45 + .55 * air.wind) + squall, 0, 1) }      // mostly nothing, now and then a breath

  /* ── footprints: each message, a few more steps towards the door ── */
  const PRINTS = cfg.prints; let laid = 0, first = 0, wait = 0, anew = false
  const begin = () => Math.max(0, PRINTS.findIndex(c => c.length && c[0][0] > ox + live.left * cols + 5))      // the first step anyone can see
  const tread = (i, on_) => {
    const cells = PRINTS[i]; if (!cells?.length) return
    const box = bounds(cells); for (const [x, y, dq] of cells) { const j = at(x, y); for (const s of [0, 1]) for (let c = 0; c < 4; c++) worn[s][j + c] = clean[s][j + c]; if (on_) { worn[0][j] = clamp(clean[0][j] + dq * 17, 34, 238); worn[0][j + 1] = clamp(clean[0][j + 1] + dq * 17, 34, 238) } }
    wipe(box); for (const n in on) if (hits(on[n].box, box)) write(art, on[n].cells); dirt.push(box)
  }

  /* ── who lives here ── */
  // After a long snowfall whatever can carry snow carries more of it. It takes an evening to come and half a night to go.
  let crown = cfg.crown || 0, crownTold = 0
  const TOPS = (cfg.tops || []).flatMap(([x, ys, up]) => ys.map((y, i) => { const e = Math.sqrt(1 - (1 - Math.min(1, Math.min(i + .5, ys.length - i - .5) / Math.min(ys.length / 2, 2 + up))) ** 2.4), v = Math.sin(x * 3.1 + i * .9) + Math.sin(x + i * .37); return [x + i, y, up * e * (.88 + .11 * v)] }))
  const crowned = () => { for (const [x, y, up] of TOPS) { const n = Math.round(up * crown); if (n) for (let j = 0; j <= n; j++) cordDots.push([x, y - n + j, 1, ...ink3(0, j === 0 ? 13 : j === 1 ? 12 : 11), 1]) } }
  const lift = (x, y) => { const q = TOPS.find(q => q[0] === Math.round(x) && Math.abs(q[1] - y) < 5); return y - (q ? Math.round(q[2] * crown) : 0) }
  const POST = cfg.posts, life = { fox: { pose: '' }, dent: { pose: '' }, owl: { pose: '', until: 0 }, cat: { pose: '', until: 60, next: 9, in: true, todo: [], now: null }, birds: [{ kind: 'he', x: 0, y: 0, next: 0, dip: 0 }, { kind: 'she', x: 0, y: 0, next: 0, dip: 0 }], pass: { x: -99, next: 40 }, train: { x: -999, next: cfg.still ? 1e9 : 95 }, slide: { next: 24 }, was: 0 }
  const show = (name, id, make) => { const l = life[name]; if (l.pose === id) return; l.pose = id; put(name, id ? make() : null) }
  // Nobody performs behind a side panel: they pick a place that can be seen in this window.
  const seen = (x, room = 6) => x > ox + live.left * cols + room && x < ox + (1 - live.right) * cols - room
  const perches = () => [[POST[0][0], POST[0][1]], [POST[1][0], POST[1][1]], [POST[2][0], POST[2][1]], [POST[3][0], POST[3][1]], [cfg.log[0], cfg.log[1]], [cfg.boat[0], cfg.boat[1]], [702, 237], [664, 292]].map(([x, y]) => [x, lift(x, y)]).filter(p => seen(p[0]) && !(life.fox.pose && Math.hypot(p[0] - HEARTH[0], p[1] - HEARTH[1]) < 34))
  const flying = []
  // Whoever comes by now and then: GUESTS.push({ step(t, dt) {}, dots(t, out) {} }). PLAY[name] = t => {} calls one of them at once.
  const GUESTS = [], PLAY = {}
  const tale = { on: null, away: [], ask: null, lift: 0 }      // the story that is on, and who has left his usual place to be in it
  // One thing at a time. Whoever wants to be looked at asks first, and afterwards the lake is left alone for a while.
  const quiet = { till: 0 }, may = (t, secs, rest = 45) => { if (t < quiet.till) return false; quiet.act = t + secs; quiet.till = t + secs + rest; return true }
  // Over there they light their lamps one by one at dusk and put them out one by one. The last one is always the same window.
  const EVENING = [[0, .30], [1.6, .10], [5, .10], [6.6, .50], [8.2, .50], [9, 0], [15.2, 0], [17.4, .85], [21.4, .85], [22.4, .58], [24, .30]]
  const lateOf = h => h > 12 ? clamp((h - 23.2) / 1.8, 0, 1) : h < 4.6 ? clamp((h + .8) / 1.8, 0, 1) : clamp((6.2 - h) / 1.6, 0, 1)      // how far the house has gone to bed
const homes = () => { if (ramp.day > .5) return 0; const h = clamp(want.hour, 0, 24), i = Math.max(1, EVENING.findIndex(e => h <= e[0])), [a, p] = EVENING[i - 1], [b, q] = EVENING[i]; return mixf(p, q, (h - a) / (b - a)) }
  // Trains over there: what went one way mostly comes back the other. They are written into the drawing itself, but only where it shows the open line: houses, trees and the spit
  // stand in front of them, and the ice mirrors them like everything else.
  const RAILS = 290, lineOpen = (x, y) => { if (x < 0 || x > 445) return false; const i = at(x, y); return worn[1][i] === 90 && worn[1][i + 1] % 16 === 15 && !worn[1][i + 2] }
  const run = { dir: Math.floor(now()) % 2 ? 1 : -1, on: null, next: null, heaped: 0, drawn: -9 }
  const depart = (t, kind) => {
    const { cells, long } = coupled(TRAINS[kind]), dir = run.dir = Math.random() < .8 ? -run.dir : run.dir, pace = { train: 8.6, railcar: 9.6, goods: 6.4, plough: 3.8 }[kind] * rand(.92, 1.08), halt = kind === 'train' ? Math.random() < .5 : kind === 'railcar' && Math.random() < .3
    run.on = { kind, cells, long, dir, pace, v: pace, x: dir > 0 ? -2 : 447, stop: halt ? (dir > 0 ? 236 : 168) : null, wait: rand(11, 19) }; run.next = t + rand(720, 1500)
  }
  const whichTrain = () => {
    const h = want.hour, r = Math.random(); if (run.heaped > 300) { run.heaped = 0; return 'plough' }
    if (h > 22.5 || h < 5.3) return r < .93 ? 'goods' : 'railcar'
    if (h > 16) return r < .55 ? 'train' : r < .8 ? 'railcar' : 'goods'
    return r < .22 ? 'train' : r < .66 ? 'railcar' : 'goods'
  }
  // What the plough throws: one arch of snow that leaves the blade steeply, leans over and comes down long behind the engine. Its lumps hang in the air
  // where they were thrown while the plough moves on. Nearest the lamps it is warm.
  const hash2 = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v) }
  const swell = (x, wide, k) => { const i = Math.floor(x / wide), f = x / wide - i; return hash2(i, k) * (1 - f) + hash2(i + 1, k) * f }
  // Above the marked rows only what is darker than the wood behind the line, or lies under snow, stands in front.
  const airOpen = (x, y) => y > 287 ? lineOpen(x, y) : y > 270 && x > -1 && x < 446 && worn[1][at(x, y)] === 90 && worn[0][at(x, y)] < 7 * 17
  const plume = (n, X, lit_, out) => {
    const force = n.v / n.pace, seen = new Set(out.map(c => c[0] * 1000 + c[1]))
    for (let u = 0; u < 34; u++) {      // higher than the engine, never higher than the church
      const x = X - (u + 3) * n.dir, lump = swell(x, 4, 5) * 1.2 + swell(x, 9, 9) * 1.5 - 1.35, s = u / 34
      const top = (u < 11 ? 2.8 + 4.6 * Math.sin(u / 11 * 1.571) : 7.2 * Math.cos((u - 11) / 23 * 1.42) + .2) * force + lump * Math.min(1, u / 6), low = top - (u < 4 ? 2.2 + u * .4 : 3.8 - 1.8 * s + lump * .5)
      for (let h = Math.max(0, Math.ceil(top - 9)); h <= top; h++) {
        const y = RAILS + 5 - h; if (seen.has(x * 1000 + y) || !airOpen(x, y)) continue
        const from = top - h, grain = hash2(x, y); if (h < low ? u < 14 || grain > .34 - .09 * (low - h) : s > .5 && grain < (s - .5) * 1.5) continue      // it comes apart towards its end, and a little of it trickles out below
        const warm = lit_ && u < 17 ? (u + (4 - from) * .8 < 5 ? 4 : u + (4 - from) < 10 ? 3 : u < 13 ? 2 : 1) : 0, q = (h < low ? 8 : from < 1.2 ? 11 : from < 2.8 ? 9 : 8) + (lit_ ? 0 : 2) - (s > .62 ? 1 : 0)
        out.push([x, y, q, q, warm, 0, 0])
      }
    }
  }
  const railway = {
    step(t, dt) {
      run.next ??= cfg.still ? 1e12 : t + rand(240, 900); if (air.thick > .5 && live.fall > .2) run.heaped += dt      // after five minutes of heavy snow the plough comes first
      if (!run.on) { if (t > run.next && live.lamp > .9 && may(t, run.heaped > 300 ? 120 : 75)) depart(t, whichTrain()); return }
      const n = run.on; let aim_ = n.pace
      if (n.stop !== null) { const way = (n.stop - n.x) * n.dir; if (way < 1) { aim_ = 0; n.v = 0; n.wait -= dt; if (n.wait < 0) n.stop = null } else aim_ = Math.min(n.pace, Math.sqrt(1.5 * way) + .3) }
      n.v = aim_ < n.v ? Math.max(aim_, n.v - 1.6 * dt) : Math.min(aim_, n.v + .7 * dt); n.x += n.v * n.dir * dt
      if (n.dir > 0 ? n.x - n.long > 447 : n.x + n.long < 0) { put('rail', null); run.on = null; return }
      const X = Math.floor(n.x), lit_ = ramp.day < .5; if (n.at === X && n.lit === lit_ || t - run.drawn < .07) return; run.drawn = t; const own = n.kind === 'goods' || n.kind === 'plough'; n.at = X; n.lit = lit_
      const out = []; for (const [back, j, ch] of n.cells) { const x = X - back * n.dir, y = RAILS + j; if (!lineOpen(x, y)) continue; const paint_ = own && FREIGHT[ch], [m, q] = paint_ ? [paint_[0], paint_[lit_ ? 2 : 1]] : !lit_ && 'yYpnR'.includes(ch) ? RAIL_KEY.k : RAIL_KEY[ch]; out.push([x, y, q, q, 0, m, 0]) }
      if (n.kind === 'plough') plume(n, X, lit_, out)
      if (own && lit_) for (let u = 1; u < 15; u++) { const x = X + u * n.dir, y = RAILS + 5; if (lineOpen(x, y)) out.push([x, y, 6, 6, u < 3 ? 4 : u < 8 ? 3 : 2, 0, 0]) }      // the rails shine in front of it
      if (lit_) for (let u = 1; u < 30; u++) for (let j = 0; j < 6; j++) { const x = X + u * n.dir, y = RAILS + j; if (Math.abs(j - 4) > .6 + u * .11 || !lineOpen(x, y)) continue; const q = worn[0][at(x, y)] / 17 - (u < 9 ? 3 : u < 19 ? 2 : 1); out.push([x, y, Math.max(0, q), Math.max(0, q), 0, 9, 0]) }      // what its lamps show of the way: the mist grows paler
      const calm = !dirt.length, when = lastScene; put('rail', out); if (calm) { send(); lastScene = when }      // no picture is drawn for it alone
    } }
  GUESTS.push(railway); for (const kind in TRAINS) PLAY[kind] = t => { put('rail', null); may(t, kind === 'plough' ? 120 : 75); depart(t, kind) }
  // At dusk the crows go to their sleeping trees behind the cabin, in the morning they come out of them: a loose crowd, everyone with
  // a beat of its own, some dawdle and some catch up. At most once each dusk. When winter comes and goes it may be geese instead.
  const flock = { on: null, key: '', due: 0 }
  const rise = (t, geese) => {
    const dawn = want.hour < 12, dir = dawn ? -1 : 1, n = geese ? 9 + Math.random() * 7 | 0 : 7 + Math.random() * 14 | 0, list = []; let back = 0
    const long_ = Math.round(n * rand(.52, .68))
    for (let i = 0; i < n; i++) {
      if (geese) { const arm = i < long_ ? 1 : -1, k = arm > 0 ? i : i - long_ + 1; list.push({ back: k * 8.5 + rand(-1.6, 1.6) + (i === n - 1 ? 9 : 0), y: arm * k * 2.7 + rand(-1.2, 1.2), beat: rand(1.55, 1.8), at: rand(0, 1) , roam: rand(.6, 1.8), slow: rand(5, 9), ph: rand(0, 6.3), gain: 0, far: false }) }
      else { back += Math.random() < .55 ? rand(4, 8) : rand(11, 25); list.push({ back, y: 9 * Math.sin(back * .045 + n) + rand(-9, 9), beat: rand(1.9, 2.7), at: rand(0, 1), roam: rand(2, 6), slow: rand(5, 11), ph: rand(0, 6.3), gain: Math.random() < .3 ? rand(-.55, .5) : rand(-.12, .12), far: Math.random() < .4 }) }
    }
    const pace = geese ? 11.5 : 9.5, long = Math.max(...list.map(b => b.back)), secs = (cols + long + 60) / pace
    flock.on = { t0: t, secs, dir, pace, list, geese, y: oy + (292 - oy) * rand(.50, .62), sink: dir * rand(8, 20) }; return secs
  }
  const passage = {
    step(t) {
      if (flock.on) { if (t - flock.on.t0 > flock.on.secs) flock.on = null; return }
      if (cfg.still) return
      const day = (want.month - 1) * 30.4 + want.date, half_ = 3.95 + 2.1 * (1 - Math.cos((day + 10) / 58.1)), h = want.hour, away = h < 12 ? h - 12.4 + half_ : h - 12.4 - half_, key = `${want.month}.${want.date}.${h < 12}`      // hours since the sun rose or set
      if (Math.abs(away) > .6 || air.thick > .5) return
      if (flock.key !== key) { flock.key = key; flock.due = Math.random() < .65 ? t + rand(60, 2000) : 1e12 }
      if (t > flock.due && may(t, 90)) { flock.due = 1e12; rise(t, (want.month === 11 || want.month === 2 && want.date > 19 || want.month === 3) && Math.random() < .6) }
    },
    dots(t, out) {
      const f = flock.on; if (!f) return; const a = t - f.t0, u = a / f.secs, body = ink3(1, .6), wing = ink3(1, 1.8)      /* dark against the last light, or nobody sees them */
      for (const b of f.list) {
        const way = f.pace * a - 12 - b.back + b.roam * Math.sin(a / b.slow + b.ph) + b.gain * (a - f.secs / 2), X = Math.floor(f.dir > 0 ? ox + way : ox + cols - way), Y = Math.floor(f.y + b.y + f.sink * u * u + 1.6 * Math.sin(a / b.slow * 1.7 + b.ph * 2) + 2.2 * Math.sin(way * .021 + 1))
        if (X < ox - 8 || X > ox + cols + 8) continue
        const rest = !f.geese && Math.sin(a * .41 + b.ph * 3) > .93, turn = ((a * b.beat + b.at + .12 * Math.sin(a * .9 + b.ph)) % 1 + 1) % 1 * 8 | 0, k = rest ? 1 : turn < 5 ? turn : 8 - turn, art_ = (f.geese ? GOOSE : b.far ? FARCROW : CROW)[k], wide = art_[0].length, top = k < 3 ? -2 : 0
        for (let j = 0; j < 3; j++) for (let i = 0; i < wide; i++) {
          const ch = art_[j][i]; if (ch === '.') continue; const x = X + (f.dir > 0 ? i : wide - 1 - i), y = Y + top + j
          if (y >= 0 && (x < 0 || x >= AW || worn[1][at(x, y)] !== 80)) continue; out.push([x - ox, y - oy, 1, ...(ch === 'X' ? body : wing), ch === 'X' ? (b.far ? .72 : .9) : b.far ? .5 : .72])      // the wood stands in front of them
        }
      }
    } }
  GUESTS.push(passage); PLAY.crows = t => { may(t, rise(t, false)) }; PLAY.geese = t => { may(t, rise(t, true)) }
  /* ── the fox: it sleeps by a warm fire and sits by a cold one. Whatever it does is a list of drawings with a time each, so nothing jumps ── */
  const FIRE_X = HEARTH[0], step_ = (pose, secs, more) => ({ pose, secs, ...more }), flip_ = f => { f.left = !f.left }
  const RISE = () => [step_('stir', .45), step_('look', rand(.7, 1.2)), step_('crouch', .30), step_('stand', .55)]
  const REST = warm => warm ? [step_('crouch', .42), step_('look', rand(1.2, 2.2)), step_('stir', .55)] : [step_('stand', .4)]
  const ROUND = () => [step_('back', .34), step_('turn', .20, { start: flip_ }), step_('stand', .16)]
  const SPRAY = (x, y, n, wild) => { for (let i = 0; i < n; i++) grains.push({ x: x + rand(-4, 4), y: y - rand(0, 3), vx: rand(-13, 13) * wild, vy: -rand(8, 30) * wild, age: 0, life: rand(.7, 1.5), foot: y + rand(0, 2), heavy: 0 }) }
  const MOUSE = f => { const from = cfg.den[0] + 13; return [
    ...(f.lies ? RISE() : [step_('stand', .4)]), step_('stretch', .9), step_('stand', .35), step_('back', 1.1), step_('turn', .2, { start: flip_ }), step_('stand', .25), step_('walk', 0, { to: from }),
    step_('stand', .5), step_('listen', 1.5), step_('stand', .35), step_('listen', 1.2), step_('crouch', .75), ...[1, 0, 1, 0].map(dx => step_('crouch', .11, { dx })), step_('crouch', .22),
    step_('hop', 1.02, { hop: 22, high: 15, end: (f, t) => { SPRAY(f.at + 5, f.y, 70, 1.15); f.dent = { x: f.at + 5, y: f.y + 1, t0: t } } }),
    ...['in', 'in2', 'in', 'in2', 'in', 'in2', 'in'].map((pose, i) => step_(pose, i ? .17 : .5)), step_('crouchS', .35, { start: f => SPRAY(f.at + 6, f.y - 3, 12, .6) }), step_('snout', 1.7),
    ...[1, 0, 1, 0, 1].map((dx, i) => step_(i < 3 ? 'snout' : 'stand', .08, { dx, start: f => SPRAY(f.at + 11, f.y - 11, 4, .4) })), step_('stand', .7), ...ROUND(), step_('walk', 0, { to: cfg.den[0] }), step_('stand', .4) ] }
  const foxy = (t, dt) => {
    const f = life.fox; if (tale.away.includes('fox')) { f.todo = null; show('fox', ''); show('dent', ''); return }
    if (!want.fox) { f.todo = null; show('fox', ''); show('dent', ''); return }
    f.warm = live.fire > (f.warm ? .05 : .10)
    if (!f.todo) Object.assign(f, { todo: [], now: null, dent: null, at: cfg.den[0], y: cfg.den[1], left: cfg.den[0] > FIRE_X, lies: f.warm, next: t + rand(6, 20), hunt: t + rand(1200, 2400), rise: t + rand(240, 600) })
    const more = want.lit > life.was, less = want.lit < life.was; life.was = want.lit
    if (f.call) { f.todo = f.call === 'hunt' ? MOUSE(f) : f.lies ? [...RISE(), step_('stretch', .8), step_('yawn', 1), step_('stretch', .3), step_('stand', .5), ...ROUND(), ...ROUND()] : [step_('stand', .5), ...ROUND(), ...ROUND()]; f.todo.push(...REST(f.warm)); f.after = f.warm; f.now = null; f.call = '' }
    const free = !f.now && !f.todo.length
    if (free) {
      if (more) f.todo = f.lies ? [step_('stir', .2), step_('look', rand(2.6, 4.4)), step_('stir', .3)] : [step_('flick', .5), step_('sit', .4), step_('flick', .4)]      // somebody new arrives
      else if (want.nudge) { f.todo = f.lies ? [step_('stir', .18), step_('look', .22), step_('away', 2.2), step_('look', .35), step_('stir', .3)] : [step_('sitback', 2.2)]; want.nudge = 0 }
      else if (less && f.lies) f.todo = [step_('twitch', .3)]
      else if (f.lies !== f.warm) { f.todo = f.warm ? REST(true) : RISE(); f.after = f.warm }
      else if (t > f.hunt && seen(cfg.den[0] + 50) && may(t, 32)) { f.call = 'hunt'; f.hunt = t + rand(1200, 2400) }
      else if (t > f.rise && f.lies && may(t, 12, 20)) { f.call = 'rise'; f.rise = t + rand(420, 1100) }
      else if (t > f.next) { const r = Math.random(); f.next = t + rand(11, 34); f.todo = !f.lies ? (r < .3 ? [step_('sitback', rand(1.4, 3))] : []) : r < .55 ? [step_('twitch', .26), step_('sleep', .2), step_('twitch', .16)] : [step_('stir', .3), step_('look', rand(1.4, 2.4)), ...(r < .8 ? [] : [step_('away', rand(1.4, 2.6)), step_('look', .5)]), step_('stir', .4)] }
    }
    let n = f.now; if (n && (n.to !== undefined ? n.there : t - n.t0 >= n.secs)) { if (n.hop) f.at += n.hop * (f.left ? -1 : 1); n.end?.(f, t); n = f.now = null }
    if (!n && f.todo.length) { n = f.now = f.todo.shift(); n.t0 = t; n.x0 = f.at; n.start?.(f, t) }
    if (!n && f.after != null) { f.lies = f.after; f.after = null }      // down or up for good, in the same moment the last drawing ends
    let pose = n ? n.pose : f.lies ? (Math.sin(t * 1.35) > .1 ? 'breathe' : 'sleep') : Math.sin(t * .9) > .86 ? 'flick' : 'sit', x = f.at + (n?.dx || 0), y = f.y
    if (n?.to !== undefined) {      // it sets off softly and slows down before it stops
      const gone = Math.abs(f.at - n.x0), left = Math.abs(n.to - f.at); f.at += Math.sign(n.to - f.at) * Math.min(left, dt * (5 + 11 * Math.min(1, gone / 5, left / 5))); n.there = left < .5; if (n.there) f.at = n.to; x = Math.round(f.at); pose = ['walk0', 'walk1', 'walk0', 'walk3'][Math.floor(gone / 3) % 4]
    }
    let lift = 0; if (n?.hop) { const u = clamp((t - n.t0) / n.secs, 0, 1); x = Math.round(f.at + n.hop * u * (f.left ? -1 : 1)); pose = u < .36 ? 'leap' : u < .66 ? 'arc' : 'dive'; lift = Math.round(n.high * 4 * u * (1 - u) - (u > .66 ? 12 * (u - .66) / .34 : 0)) }
    show('fox', pose + x + f.left + lift, () => [...shadeOf(pose, x, y, f.left, lift), ...foxCells(pose, x, y - lift, f.left, FIRE_X, y)])
    const d = f.dent, age = d ? t - d.t0 : 0, how = !d ? '' : age < 2.15 ? 'heap' : age < 2.9 ? 'low' : age < 70 ? 'hole' : 'soft'; if (d && age > 170) f.dent = null; show('dent', how, () => cellsOf(DENT[how], DENT_KEY, d.x, d.y))
  }
  PLAY.fox = () => { life.fox.call = 'hunt' }; PLAY.foxup = () => { life.fox.call = 'rise' }

  /* ── the cat: it hops onto the sill, looks out, washes, watches a flake go down, and hops off again ── */
  const sill = { flake: -1 }, PANE = { x: [668, 682], y: [269, 279], bars: [675, 273] }
  const HOP = [[8, .10], [5, .09], [2, .09], [-1, .16], [1, .10]].map(([dy, secs]) => step_('hop', secs, { dy }))
  const cat_ = t => {
    const c = life.cat, idle = !c.now && !c.todo.length
    if (tale.away.includes('cat')) { c.in = false; c.todo = []; c.now = null; c.until = t + 40; show('cat', ''); return }
    if (live.lamp < .6) { c.in = false; c.todo = []; c.now = null; show('cat', ''); return }
    if (idle && (t > c.until && (c.in || life.pass.x < 0) || c.call === 'cat')) { c.in = !c.in; c.call = ''; c.until = t + (c.in ? rand(70, 240) : rand(30, 110)); c.next = t + rand(6, 16); c.todo = c.in ? [...HOP] : HOP.slice().reverse().slice(1) }
    else if (idle && c.in && (t > c.next || c.call)) { const r = c.call === 'flake' ? 0 : c.call === 'wash' ? 1 : Math.random(); c.next = t + rand(14, 40); c.call = ''
      c.todo = r < .22 ? [step_('up', .9, { start: (c, t) => { sill.flake = t; sill.x = 673 } }), step_('up', 1.5), step_('sit', .1), step_('down', 1.3), step_('paw', .3), step_('down', .8), step_('sit', .1)] : Array.from({ length: 6 + Math.random() * 6 | 0 }, (_, i) => step_(i % 2 ? 'lick' : 'wash', rand(.24, .42))) }
    if (c.now && t - c.now.t0 >= c.now.secs) c.now = null
    if (!c.now && c.todo.length) { c.now = c.todo.shift(); c.now = { ...c.now, t0: t }; c.now.start?.(c, t) }
    const pose = c.now ? c.now.pose : c.in ? (Math.sin(t * .8) * Math.sin(t * .37) > .45 ? 'tail' : 'sit') : '', dy = c.now?.dy || 0
    show('cat', pose && pose + dy, () => cellsOf(CAT[pose], CAT_KEY, 679, PANE.y[1] + dy).filter(([x, y]) => x >= PANE.x[0] && x <= PANE.x[1] && y >= PANE.y[0] && y <= PANE.y[1] && x !== PANE.bars[0] && y !== PANE.bars[1]))      // it sits indoors: the bars of the window are in front of it
  }
  GUESTS.push({ dots(t, out) {      // the flake it looks at comes down close to the glass, rocking a little
    const u = (t - sill.flake) / 4.2; if (sill.flake < 0 || u < 0 || u > 1) return
    out.push([Math.round(sill.x + 1.3 * Math.sin(u * 9)) - ox, Math.round(262 + 21 * u) - oy, 1, ...ink3(0, 14), u > .95 ? .6 : 1]) } })
  PLAY.cat = () => { life.cat.call = 'cat' }; PLAY.catin = () => { if (!life.cat.in) life.cat.call = 'cat' }; PLAY.flake = () => { life.cat.call = 'flake' }; PLAY.wash = () => { life.cat.call = 'wash' }

  /* ── somebody in the room: with a cup, with an armful of wood, or with somebody small behind. Now and then one stays and looks out ── */
  const room = (t, dt) => {
    const p = life.pass; if (want.work && p.next > t + 9) p.next = t + rand(1.5, 5)
    if (p.x < 0 && t > p.next) { const r = Math.random(); p.x = Math.random() < .5 ? 612 : 700; p.dir = p.x < 650 ? 1 : -1; p.who = p.call ?? (r < .42 ? 0 : r < .70 ? 1 : 2); p.stay = !life.cat.in && (p.call === 0 || p.who === 0 && p.call === undefined && Math.random() < .3) ? rand(7, 14) : 0;      /* one at a time at the glass: behind the cat a person is only a lump */ p.call = undefined }
    if (p.x < 0) return
    const window_ = 679, near = Math.abs(p.x - window_)
    if (p.stay > 0 && near < .4) { p.x = window_; p.still = 1; p.stay -= dt; if (p.stay <= 0) { p.still = 0; p.x += p.dir * .5 } return }
    p.x += p.dir * 11 * dt * (p.stay > 0 ? Math.max(.25, Math.min(1, near / 6)) : 1); if (p.x < 600 || p.x > 712) { p.x = -99; p.next = t + (want.work ? rand(3, 9) : rand(70, 190)) }
  }
  const enter = who => t => { if (life.cat.in) life.cat.call = 'cat'; life.pass.x = -99; life.pass.still = 0; life.pass.call = who; life.pass.next = t + 1.6 }; PLAY.cup = enter(0); PLAY.wood = enter(1); PLAY.two = enter(2)

  const live_ = (t, dt) => {
    foxy(t, dt)
    cat_(t); room(t, dt)
    // a bough lets go of its snow
    const s = life.slide; if (t > s.next && live.fall > .2) { s.next = t + rand(38, 105); const free = cfg.pads.filter(q => seen(q[0]) && q[1] > oy + 12), [x, y, foot] = (free.length ? free : cfg.pads)[Math.floor(Math.random() * (free.length || cfg.pads.length))]; // it goes as one lump, drags powder after it, and strikes a small cloud out of the ground
      for (const [row, half] of [[0, 2], [1, 4], [2, 5], [3, 3]]) for (let u = -half; u <= half; u++) grains.push({ x: x + u + .5, y: y + row + .5, vx: u * .22 * Math.random() + 1.2 * gust(t), vy: 4 + rand(0, 2.6), age: 0, life: 6, foot: foot + rand(-2, 1), heavy: 1 })
      for (let i = 0; i < 44; i++) grains.push({ x: x + rand(-5, 5), y: y + rand(-1, 3), vx: rand(-3, 3) + 4 * gust(t), vy: rand(1, 7), age: -rand(.05, 1.1), life: rand(1.2, 2.8), foot }) }
    // powder off the ridge when the wind comes
    const g = gust(t); if (g > .15 && cfg.pads.length && Math.random() < g * 34 * dt) { const q = cfg.pads[Math.random() * cfg.pads.length | 0]; if (seen(q[0])) grains.push({ x: q[0] + rand(-5, 5), y: q[1] + rand(-2, 3), vx: rand(9, 24) * (.5 + g), vy: rand(-1, 4), age: 0, life: rand(.8, 2.2), foot: 330, dust: 1 }) }      // and off the boughs
    if (g > .12 && Math.random() < g * 26 * dt) grains.push({ x: rand(630, 712), y: 240 - rand(0, 2), vx: rand(14, 34) * (.5 + g), vy: rand(-3, 1), age: 0, life: rand(.7, 1.7), foot: 330, dust: 1 })
    for (const guest of GUESTS) guest.step?.(t, dt)
  }
  const grains = []; let last_words = null

  /* ── the cord ── */
  const TINT = [[1, .60, .22], [1, .80, .46], [1, .36, .24], [1, .68, .30], [.42, .84, .48], [1, .80, .46], [1, .50, .24], [.42, .70, 1]]
  const hang = []; cfg.cords.forEach((c, s) => { for (let i = 0; i < c.n; i++) hang.push([s, c.u ? c.u[i] : (i + .5) / c.n]) })
  const bulb = new Float32Array(100), glow = new Float32Array(100), lit = new Float32Array(25), cordDots = []
  const hidden = new Set(); for (const [y, a, b] of cfg.front || []) for (let x = a; x <= b; x++) hidden.add(y * AW + x)
  const share = f => f < .2 ? 0 : f < .4 ? .25 : f < .6 ? .5 : f < .8 ? .75 : 1
  const swing = t => {
    const wind = .35 + 1.1 * gust(t); cordDots.length = 0; crowned()
    const rope = (x, y, c, a = 1) => { if (a > 0 && !hidden.has(y * AW + x)) cordDots.push([x, y, 1, ...c, a]) }
    const sag = cfg.cords.map((c, s) => c.sag * (1 + (.07 * wind + .22 * live.kick) * Math.sin(t * (.8 + s * .11) + s * 1.9)))
    const on_ = (s, u) => { const c = cfg.cords[s]; return [c.a[0] + (c.b[0] - c.a[0]) * u, c.a[1] + (c.b[1] - c.a[1]) * u + sag[s] * 4 * u * (1 - u)] }
    // rope: twisted, so every third cell catches a little light, and thicker the nearer it hangs; snow lies on it in short lengths
    const dark = ink3(2, 1.5), wire = ink3(2, 3), twist = ink3(2, 5.5), snowy = ink3(0, 10), under = ink3(0, 7), far_ = ink3(9, 6), farther = ink3(0, 5.5)
    cfg.cords.forEach((c, s) => {
      const n = Math.ceil(Math.max(Math.abs(c.b[0] - c.a[0]), Math.abs(c.b[1] - c.a[1])) + 2), thick = c.size > .97 && c.near; let px = NaN, py = NaN
      for (let i = 0; i <= n; i++) {
        const at_ = on_(s, i / n), x = Math.floor(at_[0]), y = Math.floor(at_[1]), f = share(at_[1] - y); if (x === px && y === py) continue; px = x; py = y
        const lies = c.near && Math.sin(x * .37 + s * 2.1) + .6 * Math.sin(x * .91 + s) > .55, col = !c.near ? ((x + y) % 3 ? far_ : farther) : (x + y) % 3 ? wire : twist, flat_ = Math.abs(c.b[0] - c.a[0]) > Math.abs(c.b[1] - c.a[1])
        if (lies) rope(x, y - 1, snowy, 1 - f * .5)
        if (thick) { rope(x, y, lies ? under : col); rope(x, y + 1, col); rope(x, y + 2, dark, f) } else if (flat_) { rope(x, y, col, 1 - f); rope(x, y + 1, col, f || 0); if (f === 0) rope(x, y, col) } else rope(x, y, col)
      }
    })
    hang.forEach(([s, u], i) => {
      const c = cfg.cords[s], [x, y] = on_(s, u), big = c.big, sway = Math.round((.22 * wind + live.kick) * Math.sin(t * 1.25 + i * .9) * (big > 1 ? 1 : .4)), X = Math.floor(x) + sway - (big >> 1), Y = Math.floor(y) + 1, l = lit[i], T = TINT[i % 8]
      bulb.set([X + big * .5, Y + big * .5 + 1, l * (.95 + .05 * Math.sin(t * (.7 + .11 * (i % 5)) + i * 2.4)), c.pool(x)], i * 4); glow.set([...T, c.size], i * 4)
      const off = ink3(3, 2.5), deep = T.map((v, j) => off[j] * .7 + v * .10 + (v * .72 - v * .10) * l), full = T.map((v, j) => off[j] + v * .16 + (v - v * .16 - off[j]) * l), hot = T.map((v, j) => { const glass = off[j] * 1.5 + v * .10, on_ = v + ([1, .98, .90][j] - v) * (.85 - .60 * (ramp?.day ?? 0)); return glass + (on_ - glass) * l }), cap_ = ink3(3, 4)
      const shape = big === 1 ? ['f'] : big === 2 ? ['c.', 'hf', 'fd'] : big === 3 ? ['.c.', 'fhf', 'hhf', 'fdd'] : ['.cc.', 'fhhf', 'hhhf', 'fhfd', '.dd.']
      shape.forEach((row, b) => [...row].forEach((ch, a) => { if (ch !== '.' && !hidden.has((Y + b) * AW + X + a)) cordDots.push([X + a, Y + b, 1, ...(ch === 'h' ? hot : ch === 'd' ? deep : ch === 'c' ? cap_ : full), 1]) }))
    })
    const g = gust(t)                                                                    // dead reed nods to the wind
    const hush = -2 * (ramp.dark || 0), root_ = ink3(2, 8.6 - hush * .6), stalk = ink3(2, 9.4 - hush * .4), dry = ink3(2, 12 + hush * .5), tuft = ink3(2, 6 - hush), cap = ink3(0, 12 + hush)      // by night it steps back towards the tone of the snow
    for (const [x, y, tall, lean, head, ph, snapped] of cfg.reeds) {      // straw colour, dark at the foot; some carry a head, some a cap of snow, some are broken
      const bend = (.5 + 3.2 * g) * Math.sin(t * (.55 + .2 * Math.sin(ph)) + ph + x * .02) + g * 3, stop = snapped ? tall * .62 : tall; let X = x, Y = y
      for (let i = 0; i <= tall; i++) {
        const u = i / tall, over = Math.max(0, i - stop), fx = x + lean * Math.min(i, stop) + bend * Math.min(1, tall / 18) * u * u + over * .5, col = i < 2 || u < .16 ? root_ : over ? tuft : u > .72 ? dry : stalk; X = Math.round(fx); Y = y - Math.round(i - over * 1.9)
        cordDots.push([X, Y, 1, ...col, 1])
        if (head && i < tall && i > tall - (tall > 30 ? 8 : 4)) { cordDots.push([X, Y, 1, ...tuft, 1]); if (tall > 30) cordDots.push([X + 1, Y, 1, ...root_, 1]) }
      }
      if (head) { cordDots.push([X, Y, 1, ...cap, 1]); if (tall > 30) cordDots.push([X + 1, Y, 1, ...cap, 1], [X, Y - 1, 1, ...cap, 1]) }
    }
  }

  /* ── the fire: leaning tongues, each breathing in its own time ── */
  const FW = 25, FH = 40, heatmap = new Float32Array(FW * FH), sparks = [], tongue = [[-4.2, .62, 1.7, 4], [0, 1, 1.1, 2], [4, .70, 2.3, 5], [-1.8, .82, 3.1, 3], [2.2, .78, 2.7, 3]]      // place, size, haste, and how high up in the wood it is rooted
  // what scene.py left in the sheet: 1 stands before the flame, 2 is the bed, 3 the charred side of a log
  const pit = Array.from({ length: FW * FH }, (_, i) => { const x = HEARTH[0] - 12 + i % FW, y = HEARTH[1] + 4 - FH + (i / FW | 0), j = at(x, y), b = clean[1][j + 1] & 15, mat = clean[1][j] / 10 | 0; return y > HEARTH[1] - 9 && b < 4 && (mat === 2 || mat === 3 || mat === 0 && b === 1) ? b : 0 })
  let burnt = -1
  const burn = t => {
    const beat = Math.floor(t * 12); if (beat === burnt) return; burnt = beat; const T = beat / 12
    const f = live.fire * live.lamp, g = gust(t); heatmap.fill(0)
    if (f > .06) for (const [x0, share, speed, root] of tongue) {
      const tall = (4 + 22 * f ** .85) * share * (.80 + .20 * Math.sin(T * speed * 3.1 + x0) + .14 * Math.sin(T * speed * 5.3 + x0 * 2)), wide = (2.2 + 2.6 * f) * (.75 + .25 * share), lean = (Math.sin(T * speed * 1.3 + x0) * 2.2 + g * 5) * f
      for (let up = 0; up < tall && up + root < FH; up++) { const u = up / tall; if (share < .75 && u > .54 && u < .70 && Math.sin(T * speed * 2.2 + x0) > .45) continue      // a side tongue tears off
        const mid = 12 + x0 * (1 - u * .8) + lean * u * u + Math.sin(up * .55 - T * 7 * speed + x0) * .9 * u, wide_ = wide * (up < 1 ? .45 : up < 3 ? .78 : 1) * (1 - u) ** .62 * (1 + .18 * Math.sin(up * .9 - T * 9)); for (let x = Math.ceil(mid - wide_); x <= mid + wide_; x++) if (x >= 0 && x < FW) { const i = (FH - 1 - up - root) * FW + x, inner = 1 - Math.abs(x - mid) / (wide_ + .6), v = .22 + inner * .62 + (1 - u) * .34 - u * .30; if (v > heatmap[i]) heatmap[i] = v } }
    }
    // embers: clumps that breathe apart from each other, and crawl along the underside of the logs
    for (let i = 0; i < pit.length; i++) if (pit[i] > 1) {
      const x = i % FW, y = i / FW | 0, clump = Math.floor((x + y * 2) / 3), own = Math.sin(x * 12.9 + y * 78.2) * .5 + .5, breath = Math.sin(T * (.7 + .13 * (clump % 4)) + clump * 2.4) * Math.sin(T * .31 + clump), h = pit[i] === 2 ? .30 + .24 * own + .20 * breath + .42 * f - .035 * Math.abs(x - 12) : .06 + .22 * own + .20 * breath + .40 * f
      if (h * live.lamp > heatmap[i]) heatmap[i] = h * live.lamp
    }
    if (f > .12 && Math.random() < f * f * .5 + .02) sparks.push({ x: rand(-4, 4), y: -8 - 14 * f, vx: rand(-3, 3) + g * 8, vy: rand(-24, -12) * (.5 + f * .7), age: 0, life: rand(1.2, 3.2) })
  }
  const FLAME = [[.18, [.52, .13, .08]], [.34, [.82, .26, .08]], [.52, [.97, .47, .13]], [.72, [1, .72, .27]], [.94, [1, .93, .68]]]
  const flames = out => {
    const X = HEARTH[0] - ox - 12, Y = HEARTH[1] + 4 - oy - FH
    if (live.lamp < .05) return
    for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { const h = heatmap[y * FW + x]; if (h < .18 || pit[y * FW + x] === 1 || tale.on?.folk.cells.has((Y + y + oy) * AW + X + x + ox)) continue; let i = 0; while (i < 4 && h >= FLAME[i + 1][0]) i++; out.push([X + x, Y + y, 1, ...FLAME[i][1], i ? 1 : .8]) }
    for (const s of sparks) { const l = 1 - s.age / s.life; if (l > .25 || Math.sin(s.age * 23) > 0) out.push([HEARTH[0] - ox + s.x, HEARTH[1] - 2 - oy + s.y, 1, 1, .42 + .4 * l, .12 + .35 * l, live.lamp * (l > .4 ? 1 : .6)]) }
  }

  /* ── snow. You only see it where there is light: in the lamp cones, round the fire, before the moon ── */
  let drift = [], landing = new Float32Array(0), beams = []
  const light = () => {
    const day = ramp.day, l = live.lamp * (1 - .75 * day), full = .5 - .5 * Math.cos(want.moon[2] * 6.28318); beams = []
    const add = (x, y, r, p, c) => { if (p > .03) beams.push([x - ox, y - oy, 1 / (r * r), p, ...c]) }
    add(645, 288, 44, .95 * l, [1, .80, .52]); add(677, 288, 30, .55 * l, [1, .78, .50]); add(712, 280, 22, .30 * l, [1, .70, .42]); add(HEARTH[0], HEARTH[1] - 14, 18 + 44 * live.fire, 1.05 * live.fire * l, [1, .66, .36])
    if (want.moon[3] > 0) add(stars[0], stars[1], 46, .60 * full * want.moon[3] * ramp.dark, [.92, .96, 1])
    for (let i = 0; i < 25; i++) if (bulb[i * 4 + 2] > .05) add(bulb[i * 4], bulb[i * 4 + 1], 5 + 9 * glow[i * 4 + 3], .55 * bulb[i * 4 + 2] * (1 - .7 * day), TINT[i % 8])
    beams.base = mixf(.15 + .12 * full * want.moon[3], .72, day); beams.sky = mixf(.40 + .14 * full * want.moon[3], .92, day)      // a flake close by is seen even at night, one far off only as a breath
  }
  const snow = (t, out) => {
    if (live.fall < .01) return
    const c = k / dpr, cold = ink3(0, 12.5)
    const drop = (x, y, z, near, sure) => {
      const X = Math.floor(x / c), Y = Math.floor(y / c); if (X < 0 || Y < 0 || X >= cols || Y >= rows) return
      let I = beams.base * (.35 + .75 * near), r = cold[0] * I, g = cold[1] * I, b = cold[2] * I
      for (const m of beams) { const dx = X - m[0], dy = Y - m[1], d = (dx * dx + dy * dy) * m[2]; if (d < 4) { const p = m[3] * Math.exp(-d) * (.45 + .6 * near); I += p; r += m[4] * p; g += m[5] * p; b += m[6] * p } }
      const a = Math.max(sure, Math.min(1, Math.round(I * 1.15 * 5) / 5) * (1 - ramp.day * clamp(1.6 - air.fine / .1, 0, 1))) * snowing_(); if (a < .1) return      // by day, out of a clear sky, a flake is seen only just before it lands
      out.push([X, Y, z, r / I, g / I, b / I, a])
    }
    for (let i = 0; i < landing.length; i += 8) { const s = landing[i + 2] - t, ph = landing[i + 3]; if (s < 0) continue; const y = landing[i + 1] - landing[i + 6] * s; if (y < -20) continue; drop(landing[i] - 5 * s + 13 * (Math.sin(.6 * s + ph) - Math.sin(ph)), y, 1, .8, clamp(1 - s / 2.2, 0, .9)) }
  }
  const field = gl.createVertexArray(), seeds = gl.createBuffer(); let sown = 0
  gl.bindVertexArray(field); gl.bindBuffer(gl.ARRAY_BUFFER, seeds); for (const [at, off] of [[0, 0], [1, 16]]) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 32, off) } gl.bindVertexArray(null)
  const sow = () => {      // per ten thousand cells: 120 of powder, 46 flakes, 11 big ones, if the sky gives all it has
    const cells = cols * rows / 1e4, a = []; for (const [kind, per, deep] of [[0, 120, 1.5], [1, 46, 1.1], [2, 11, .8]]) for (let i = Math.round(Math.min(per * cells, per * 70)); i > 0; i--) a.push(Math.random(), Math.random(), Math.random() ** deep, Math.random(), kind, rand(.3, .9), rand(0, 6.28), 0)
    sown = a.length / 8; gl.bindBuffer(gl.ARRAY_BUFFER, seeds); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(a), gl.STATIC_DRAW)
  }
  const beam4 = new Float32Array(34 * 4), beam3 = new Float32Array(34 * 3)
  const snowing_ = () => live.fall * clamp((build_ - 2.3) / 1.1, 0, 1)      // nothing falls over bare paper
  const fallen = t => {
    if (snowing_() < .01 || !sown) return
    const u = flakes.u, n = Math.min(34, beams.length); for (let i = 0; i < n; i++) { beam4.set(beams[i].slice(0, 4), i * 4); beam3.set(beams[i].slice(4, 7), i * 3) }
    gl.useProgram(flakes.p); gl.uniform2f(u.uGrid, cols, rows); gl.uniform1f(u.uTime, t % 10000); gl.uniform1f(u.uFell, aloft.fell); gl.uniform1f(u.uBlown, aloft.blown); gl.uniform1f(u.uSwing, air.swing); gl.uniform1f(u.uFall, snowing_()); gl.uniform1f(u.uBase, beams.sky); gl.uniform3f(u.uHow, air.fine * (1 - ramp.day * clamp(1.6 - air.fine / .1, 0, 1)), air.mid, air.big); gl.uniform3fv(u.uCold, ink3(0, 12.5)); gl.uniform4fv(u.uBeam, beam4); gl.uniform3fv(u.uTone, beam3); gl.uniform1i(u.uBeams, n)
    { const on_ = clamp((1 - live.dim) / .5, 0, 1); gl.uniform1f(u.uCell, k); gl.uniform4f(u.uLines, -99, 9999, 9999, on_ * (want.pale ? .35 : 1)) }
    { const at_ = want.words ?? last_words, c_ = k / dpr; if (at_) gl.uniform4f(u.uHush, (at_[0] + at_[2] / 2) / c_, (at_[1] + at_[3] / 2) / c_, at_[2] / 2 / c_ + 10, at_[3] / 2 / c_ + 8); gl.uniform1f(u.uSoft, at_ ? live.mist * (want.pale ? .2 : .7) : 0) }
    gl.bindVertexArray(field); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.POINTS, 0, sown); gl.disable(gl.BLEND)
  }
  const crumbs = out => { for (const g of grains) { if (g.age < 0) continue; const w = Math.exp(-((g.x - 645) ** 2 + (g.y - 290) ** 2) / 1600) * live.lamp * 4, a = g.dust ? .5 * (1 - g.age / g.life) : Math.min(1, (g.life - g.age) * 3) * (g.heavy ? .95 : .55); if (a > .08) out.push([g.x - ox, g.y - oy, 1, ...ink3(0, g.heavy ? 11 : 9.5, w), a]) } }
  const chance = n => { const v = Math.sin(n * 127.1 + 3.7) * 43758.5453; return v - Math.floor(v) }      // always the same for the same number
  // New Year's Eve, over the other shore and without a sound: want.party says how much of it, 0 to 1. A few wide flowers, small ones between them, then a rest; the lake shows them once more.
  const rockets = [], fumes = [], cues = []; let party = 0, partyTill = 0, wave = 0, lids = null, great = false
  const what = (x, y) => y < 0 ? 8 : y >= AH || x < 0 || x >= AW ? -1 : Math.floor(clean[1][at(Math.floor(x), Math.floor(y))] % 100 / 10)
  // every colour as it cools: white hot, itself, dull, an ember. GO_WITH: whose heart sits in whose flower
  const HUES = [
    [[1, .95, .80], [1, .77, .42], [.80, .46, .24], [.46, .27, .25]],
    [[1, .91, .80], [1, .56, .42], [.74, .33, .33], [.42, .22, .31]],
    [[.95, .98, 1], [.62, .80, 1], [.35, .52, .86], [.22, .32, .60]],
    [[.93, 1, .95], [.54, .86, .76], [.27, .56, .64], [.18, .33, .50]],
    [[.97, .94, 1], [.76, .69, 1], [.47, .42, .82], [.28, .27, .56]]], GO_WITH = [1, 0, 4, 2, 2]
  const SLOW = { mum: 4.2, pearl: 4.4, willow: 6.2, palm: 4.4, fan: 2.6 }
  // [seconds into the wave, wide or small, kind]
  const WAVES = [
    [[0, 0, 'mum'], [.7, 0, 'palm'], [1.7, 1, 'pearl'], [2.7, 1, 'mum'], [3.8, 1, 'willow']],
    [[0, 0, 'fan'], [.5, 0, 'fan'], [1, 0, 'fan'], [1.7, 1, 'palm'], [3.1, 0, 'mum']],
    [[0, 1, 'mum'], [1.4, 1, 'mum'], [2.3, 0, 'mum'], [2.9, 0, 'pearl']],
    [[0, 1, 'willow'], [2.6, 0, 'mum']]]
  const wordy = () => { const w = want.words, c_ = k / dpr; return w && [ox + w[0] / c_ - 6, oy + w[1] / c_ - 6, ox + (w[0] + w[2]) / c_ + 6, oy + (w[1] + w[3]) / c_ + 6, oy + (w[1] + w[3] + 130) / c_] }      // the last one: the message box stands right below the words
  const rocket = (t, big, kind) => {
    const a = ox + live.left * cols + 6, b = Math.min(470, ox + cols * (1 - live.right) - 8); if (b < a + 24) return
    const wide = kind === 'fan' ? rand(14, 24) : big ? Math.min(rand(37, 54), (b - a) * .3) * (want.talk ? .75 : 1) : Math.min(rand(9, 17), (b - a) * .3), side = Math.min(wide * .8, (b - a) * .4), text = wordy()
    let best = null; for (let i = 0; i < 28; i++) {      // where there is room beside the others and beside the words
      const x = rand(a + side, b - side); let y = big ? Math.max(oy + wide * .85 + 4, 268 - wide * 1.25 - rand(0, text ? 150 : 40)) : Math.max(oy + wide + 4, 272 - wide * 1.5 - rand(8, 62))
      if (kind === 'fan') { y = 200; while (y < 300 && what(x, y) === 8) y++; y += 2 }      // out of the wood over there
      const bad = rockets.reduce((s, q) => s + Math.max(0, 1 - Math.hypot(q.x - x, q.top - y) / ((q.wide + wide) * .95)), 0) + (text ? 5 * Math.max(0, Math.min(x + wide, text[2]) - Math.max(x - wide, text[0])) * Math.max(0, Math.min(y + wide, text[4]) - Math.max(y - wide, text[1])) / (4 * wide * wide) : 0)
      if (!best || bad < best.bad) best = { x, y, bad }
    }
    let hue = kind === 'willow' ? 0 : Math.random() * 5 | 0; for (let i = 0; i < 5 && kind !== 'willow' && (rockets.some(q => q.hue === hue) || big && !hue); i++) hue = (hue + 2) % 5      // gold belongs to the willow
    if (big && kind !== 'willow' && hue > 1 && !rockets.some(q => q.hue === 1) && Math.random() < .4) hue = 1      // a warm one shows best on all that blue
    rockets.push({ kind, big, x: best.x, top: best.y, lean: rand(-3, 3) * (big ? 2 : 1), t0: t, up: kind === 'fan' ? .05 : big ? rand(1.5, 1.9) : rand(1.1, 1.5), hue, wide, seed: Math.random() * 99, smoked: false })
  }
  PLAY.party = t => { party = t; partyTill = t + 40; wave = 0; cues.length = 0 }
  GUESTS.push({
    step(t) {
      const much = t < partyTill ? 1 : want.party || 0; if (!much) { party = 0; cues.length = 0; return }
      if (!party) party = t + rand(3, Math.min(40, 9 / much))
      if (much > .9 !== great) { great = !great; if (great) party = Math.min(party, t + rand(.5, 2)) }      // five to midnight does not wait for a single one from the evening
      if (much > .9) quiet.till = Math.max(quiet.till, t + 9)      // its great hour: nobody else is asked
      else party = Math.min(party, t + 22 / much)      // the evening moves on while the next one waits
      if (live.lamp < .9) return
      while (cues.length && cues[0][0] <= t) { const [due, big, kind] = cues.shift(); if (t - due < 2) rocket(t, big, kind) }
      if (t < party) return
      if (much > .9) { const all = WAVES[wave % 4]; for (const [s, big, kind] of all) cues.push([t + s * rand(.9, 1.15), big, kind]); cues.sort((a, b) => a[0] - b[0]); party = t + all.at(-1)[0] + rand(5.5, 8.5) + (wave % 3 === 2 ? rand(4, 9) : 0); wave++ }
      else if (may(t, 8, 5)) { const big = Math.random() < much * .5; rocket(t, big, ['mum', 'mum', 'palm', 'willow', big ? 'pearl' : 'fan'][Math.random() * 5 | 0]); party = Math.random() < much * .8 ? t + rand(1.5, 4) : t + rand(.5, 1.5) * 14 / much; if (party < t + 5) quiet.till = t } else party = t + rand(6, 14)
    }
  })
  const fest = (t, out) => {
    if (!rockets.length && !fumes.length) return
    const sunlit = ramp.day > .5, step_ = a => a > .8 ? 1 : a > .55 ? .75 : a > .32 ? .5 : a > .13 ? .28 : 0      // few steps, no soft fading
    const text = wordy(), up_ = new Map(), down = new Map(), keep = (map, x, y, c, a) => { const id = y * AW + x, old = map.get(id); if (!old || old[3] <= a) map.set(id, [x, y, c, a]) }
    const dot = (x, y, c, a) => {
      x = Math.floor(x); y = Math.floor(y); a = step_(text && x > text[0] && x < text[2] && y > text[1] && y < text[3] ? a * .4 : a) * (want.talk ? .7 : 1); if (!a) return; if (what(x, y) === 8) keep(up_, x, y, c, a)
      // in the ice it lies flatter, in short level strokes, and whole rows of it are missing
      const m = Math.floor(301 + (300 - y) * .27), far = m - 300; if (Math.sin(m * 2.3 + Math.floor(t * 3) * .9) < -.1 || (x * 3 + m * 5) % 7 > 4) return
      const j = Math.floor(x + Math.sin(m * 1.7 + t * 2.2) * (.8 + far * .025)); for (let q = 0; q < 2 + (far > 24); q++) if (what(j + q, m) === 7) keep(down, j + q, m, c, a * .5)
    }
    // smoke stays where a rocket opened, for a while, then the air takes it along and it thins out cell by cell
    for (let i = fumes.length - 1; i >= 0; i--) {
      const f = fumes[i], age = (t - f.t0) / f.life; if (age > 1) { fumes.splice(i, 1); continue } if (age < 0) continue
      const x = f.x + (t - f.t0) ** 1.5 * .55, y = f.y - (t - f.t0) * .25, c = ink3(0, sunlit ? 12 : 5.5), a = Math.min(1, age * 8)
      for (const [dx, dy, r, keep] of f.lumps) { const R = r * (.8 + .7 * age); for (let v = -Math.ceil(R * .6); v <= R * .6; v++) for (let q = -Math.ceil(R); q <= R; q++) { const e = (q / R) ** 2 + (v / (R * .6)) ** 2; if (e > 1 || chance(q * 7.3 + v * 13.1 + keep) < age * 1.25 - .15 + e * .25) continue; const X = Math.floor(x + dx * (1 + .8 * age)) + q, Y = Math.floor(y + dy) + v; if (what(X, Y) === 8) out.push([X - ox, Y - oy, 1, ...c, a * (v < 0 ? .30 : .20)]) } }
    }
    // One spark and the thread behind it, cell after cell: long while it is fast, short once the air has slowed it. h is its own age, 0 to 1; near the end it flickers and goes out by itself.
    const spark = (P, w, reach, most, hue, h, seed) => {
      if (w < 0 || h >= 1 || (h > .7 && chance(seed * 7 + Math.floor(t * 9)) < (h - .7) * 2.4)) return
      const [x0, y0] = P(w), [x1, y1] = P(Math.max(0, w - .02)), step = 1 / Math.max(2.2, Math.hypot(x0 - x1, y0 - y1) / .02), n = Math.min(most, Math.ceil(Math.min(reach, w) / step))
      for (let q = 0; q <= n; q++) { const u = w - q * step, tail = q / (n + 1); if (u < 0) break; if (tail > .4 && chance(seed + Math.floor(u * 14) * 1.7) < (tail - .4) * 1.3) continue; const [x, y] = P(u); dot(x, y, hue[Math.min(3, h * 2.5 + tail * 1.5 | 0)], (1 - tail * .7) * (h > .86 ? .6 : 1)) }
    }
    for (let i = rockets.length - 1; i >= 0; i--) if (t - rockets[i].t0 - rockets[i].up > SLOW[rockets[i].kind] * (.72 + rockets[i].wide / 150)) rockets.splice(i, 1)
    for (const r of rockets) {
      const u = t - r.t0, v = u - r.up, life_ = SLOW[r.kind] * (.72 + r.wide / 150), X0 = r.x + r.lean, hue = HUES[r.hue], heart = HUES[GO_WITH[r.hue]], fall = w => w - 1 + Math.exp(-w)
      if (v < .5 && r.kind !== 'fan') {      // it climbs, slower and slower, and loses sparks on the way
        const way = s => { const e = 1 - (1 - clamp(s / r.up, 0, 1)) ** 1.9; return [r.x + r.lean * e + .7 * Math.sin(s * 9 + r.seed), 294 - (294 - r.top) * e] }
        if (v < 0) for (let q = 0; q < (r.big ? 9 : 5); q++) { const [x, y] = way(u - q * .022); dot(x, y, HUES[0][q < 2 ? 0 : q < 5 ? 1 : 2], 1 - q * .09) }
        for (let n = Math.floor(Math.min(u, r.up) / .035), j = n; j > n - 22 && j > 0; j--) { const age = u - j * .035, end = .25 + .5 * chance(j * 3.1 + r.seed); if (age > end || !r.big && j & 1) continue; const [x, y] = way(j * .035); dot(x + (chance(j + r.seed) - .5) * (1 + 7 * age), y + 5 * age + 8 * age * age, HUES[0][age < end * .5 ? 2 : 3], .9 - age) }
        if (v < 0) continue
      }
      if (!r.smoked) { r.smoked = true; fumes.push({ x: X0, y: r.top - (r.kind === 'fan' ? 3 : 0), t0: t + (r.kind === 'fan' ? 1 : 1.2), life: rand(8, 13), lumps: Array.from({ length: 2 + (r.wide > 14) + 2 * r.big }, () => [rand(-.5, .5) * r.wide, rand(-.3, .35) * r.wide, rand(2, 3.4) + r.wide * .08, Math.random() * 99]) }) }
      if (r.kind !== 'fan' && v < .30) { const R = (r.big ? 4.6 : 2.2) * (1 - v / .34); for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) { const e = Math.hypot(x, y); if (e <= R) dot(X0 + x, r.top + y, e < R * .6 ? hue[0] : hue[1], 1) } }
      if (r.big && v < 1.5) {      // the snow answers: the other shore, and the upper edges over here
        const g = Math.min(1, v / .15) * (1 - v / 1.5), c = hue[1]
        for (let y = 299; y < 305; y++) for (let x = Math.floor(X0) - 80; x < X0 + 80; x++) if (what(x, y) === 9 && chance((x + y * 3 >> 3) * 3.7 + y * 5 + Math.floor(r.seed)) > Math.abs(x - X0) / 80 + (y - 299) * .09) out.push([x - ox, y - oy, 1, ...c, g > .5 ? .22 : .12])
        if (!lids) { lids = []; for (let x = 0; x < 560; x++) for (let y = 300; y < AH; y++) if (what(x, y) === 0 && what(x, y - 1) !== 0) lids.push([x, y]) }
        for (const [x, y] of lids) { const d = Math.abs(x - X0) / 170 + (y - 300) / 260; if (d < 1 && chance((x >> 2) * 2.3 + y * 7.1) < g * 1.5 * (1 - d)) out.push([x - ox, y - oy, 1, ...c, g > .5 ? .26 : .14]) }
      }
      if (r.kind === 'mum' || r.kind === 'pearl') {      // built in rings, the outer one the evenest; the heart has the neighbouring colour. Pearls hang loosely, or their rings look like a dial
        const n0 = Math.round(10 + r.wide * .54), pearl = r.kind === 'pearl'
        for (const [ring, n, far, lag] of [[0, n0, 1, 0], [1, Math.round(n0 * .7), .70, .03], [2, Math.round(n0 * .4), .36, .06]]) for (let j = 0; j < n; j++) {
          const id = ring * 50 + j + r.seed, a = (j + .5 * (ring & 1) + (chance(id) - .5) * (pearl ? 1.3 : .45)) / n * 6.2832 + r.seed, R = r.wide * far * (pearl ? .70 + .36 * chance(id * 1.7) : .92 + .13 * chance(id * 1.7)), w = v - lag, C = Math.cos(a) * R, D = Math.sin(a) * R * .95
          spark(s => { const e = 1 - Math.exp(-2.1 * s); return [X0 + C * e + s * .9, r.top + D * e + 5.5 * fall(s)] }, w, pearl ? .16 : r.big ? 1.15 : .6, pearl ? 6 : 3 + r.wide * .6, ring === 2 ? heart : hue, w / (life_ * (ring === 2 ? .5 : .62 + .38 * chance(id * 3.3))), id)
          if (pearl && r.big && w > .25) { const e = 1 - Math.exp(-2.1 * w), h = w / (life_ * (.5 + .3 * chance(id * 3.3))); if (h < 1) for (const [p, q] of [[1, 0], [0, 1], [1, 1]]) dot(Math.floor(X0 + C * e + w * .9) + p, Math.floor(r.top + D * e + 5.5 * fall(w)) + q, (ring === 2 ? heart : hue)[Math.min(3, 1 + h * 2.4 | 0)], h < .7 ? 1 : .5) }      // round heads
        }
      } else if (r.kind === 'willow') {      // long threads that open, bend and hang
        const n = Math.round(9 + r.wide * .42); for (let j = 0; j < n; j++) {
          const id = j + r.seed, a = (j + (chance(id) - .5) * .6) / n * 6.2832, R = r.wide * (j & 1 ? .95 : .62) * (.88 + .2 * chance(id * 1.7)), C = Math.cos(a) * R, D = Math.sin(a) * R * .62 - r.wide * .22
          spark(s => { const e = 1 - Math.exp(-1.9 * s); return [X0 + C * e + s * .7, r.top + D * e + r.wide * .20 * fall(s)] }, v, 1.5, 6 + r.wide * .55, hue, v / (life_ * (.70 + .30 * chance(id * 3.3))), id)
        }
      } else if (r.kind === 'palm') {      // few thick arms that bow, and a trunk
        const n = r.big ? 9 : 7; for (let j = 0; j < n; j++) {
          const id = j + r.seed, a = Math.PI * (1.08 - 1.16 * (j + .5) / n) + .10 * Math.sin(j * 9 + r.seed), R = r.wide * (.88 + .16 * chance(id * 1.7)), C = Math.cos(a) * R, D = -Math.sin(a) * R * .85, h = v / (life_ * (.74 + .26 * chance(id * 3.3)))
          for (let q = 0; q < (r.big ? 3 : 1); q++) spark(s => { const e = 1 - Math.exp(-2.2 * s); return [X0 + C * e + s * .7, r.top + D * e + r.wide * .17 * fall(s) + q] }, v - q * .05, q ? .5 : .8, (q ? .35 : .6) * r.wide, hue, h + q * .16, id + q * 9)
        }
        for (let q = 0; q < (r.big ? 22 : 9); q++) if (chance(q + r.seed) > v * .7) dot(X0 - r.lean * q * .04, r.top + 2 + q * 1.5 + v * 2, hue[v < .5 ? 1 : v < 1 ? 2 : 3], .9 - q * .03 - v * .3)
      } else for (let j = 0; j < 7; j++) {      // a small fan out of the wood over there, one jet after the other
        const seat = (j + .5) / 7, id = j + r.seed, a = Math.PI * (.78 - .56 * seat), R = r.wide * (.85 + .25 * chance(id)), w = v - Math.abs(seat - .5) * .7
        spark(s => { const e = 1 - Math.exp(-2.4 * s); return [r.x + Math.cos(a) * R * e, r.top - Math.sin(a) * R * 1.35 * e + 5 * s * s] }, w, .4, 9, hue, w / 1.9, id)
      }
    }
    for (const map of [down, up_]) for (const [x, y, c, a] of map.values()) out.push([x - ox, y - oy, 1, ...(sunlit ? c.map(q => q * q * .86) : c), a * (sunlit ? .8 : 1)])
  }
  // They fly in waves: a few quick beats carry them up, then the wings close and they drop a little.
  const wings = (t, out) => {
    for (const b of life.birds) if (b.fly) {
      const f = b.fly, s = Math.max(0, t - f.t0), u = clamp(s / f.T, 0, 1), left = f.T - s, e = f.gone ? u ** 1.35 : 1 - (1 - u) ** 1.35, c = u * f.beats % 1, calm = Math.min(1, u * 5, (1 - u) * 4)
      const x = mixf(f.from[0], f.to[0], e), y = mixf(f.from[1], f.to[1], e) + 1 - f.arc * Math.sin(Math.PI * u) + 4.6 * Math.cos(c * 6.28) * calm, quick = ['up', 'mid', 'down', 'mid'][Math.floor(t / .045) & 3]
      const pose = !f.gone && left < .34 ? (Math.floor(t / .06) & 1 ? 'flare' : 'up') : c < .56 || u < .12 ? quick : 'tuck'
      loose(poseOf(FINCH_FLY[pose], FINCH_KEYS[b.kind], Math.round(x) + (b.face ? -2 : 2), Math.round(y) - 4, b.face, 'h'), out)
    }
  }

  // Drawings that move by themselves are laid over the picture as loose cells, in the tones of the hour.
  const loose = (cells, out, show_ = null, a = 1) => { const far = .5 + .5 * clamp(live.side ?? 0, -1, 1); for (const [x, y, l, r, w, m] of cells) if (!show_ || show_(x, y)) out.push([x - ox, y - oy, 1, ...ink3(m, mixf(l, r, far), w), a]) }
  const along_ = (keys, u) => { let i = 0; while (i < keys.length - 2 && u > keys[i + 1][0]) i++; const [a, p] = keys[i], [b, q] = keys[i + 1]; return mixf(p, q, smooth(a, b, u)) }      // from height to height, softly
  // what a landing shakes off a snowy place
  const shed = (x, y, n, foot = y + 14) => { for (let i = 0; i < n; i++) { const up = i % 3 === 0, side = rand(-1, 1); grains.push({ x: x + side * 4, y: y + rand(-1, 1), vx: side * (up ? 11 : 5), vy: up ? rand(-9, -3) : rand(-2, 3), age: -rand(0, .3), life: up ? rand(.9, 1.9) : rand(.8, 1.3), foot: foot + rand(-4, 4), ...(up ? { dust: 1 } : { heavy: i % 3 === 1 ? 0 : 1 }) }) } }

  /* ── the owl: by night it sits on the ridge, where the sky shows between two spruces and the smoke keeps clear ── */
  {
    const SEAT = [665, 241], SPAN = 11, o = Object.assign(life.owl, { at: SEAT, mode: '', t0: 0, look: 'front', until: 0, back: 0, stay: 0, ask: 0, fuss: 0, act: '', act0: 0, dir: 1, born: null })
    const go = (mode, t) => { o.mode = mode; o.t0 = t; o.act = ''; o.x0 = ox + live.left * cols - 16 }
    const BEATS = { in: [[.03, .5], [.085, .56], [.235, .62], [.40, .54], [.455, .66], [.63, .6], [.79, .46], [.835, .46]], out: [[0, .46], [.045, .46], [.09, .5], [.14, .56], [.30, .64], [.47, .54], [.525, .6], [.74, .66]] }, TILT = { in: [[.15, .225], [.33, .39], [.53, .60], [.71, .78]], out: [[.22, .29], [.40, .46], [.64, .73]] }      // when a wing beat begins and how long it takes; in between it glides, now flat, now leaning to one side
    const beat = (mode, u) => { for (const [b, long] of BEATS[mode]) { const v = (u - b) * SPAN / long; if (v >= 0 && v < 1) return v } return -1 }
    const wing = v => v < 0 ? 'glide' : v < .34 ? 'up' : v < .46 ? 'mid' : v < .84 ? 'down' : 'mid'
    // one look, one blink, now and then ruffled feathers or a wing stretched out to the side
    const sit = t => {
      const s = t - o.t0; if (s < .20) return ['touch', 0]; if (s < .48) return ['fold', 0]; if (s < 1.1) return ['front', 0]; if (s < 1.75) return ['shake', Math.floor(s * 11) & 1]
      if (!o.fuss) o.fuss = t + rand(30, 90)
      if (t > o.fuss && !o.act) { o.act = Math.random() < .6 ? 'puff' : 'stretch'; o.act0 = t; o.side = Math.random() < .5 ? 1 : 0 }
      if (o.act) { const a = t - o.act0; if (o.act === 'puff') { if (a < 3.4) return [a < .25 ? 'shut' : 'puff', 0]; if (a < 4) return ['shake', Math.floor(a * 11) & 1] } else { if (a < .3) return ['fold', 0]; if (a < 2.9) return ['stretch', o.side]; if (a < 3.2) return ['fold', 0] } o.act = ''; o.fuss = t + rand(60, 200); o.look = 'front'; o.until = t + 3 }
      if (t > o.until) { o.look = o.look === 'front' ? (Math.random() < .5 ? 'left' : 'right') : 'front'; o.until = t + rand(3, 13) }
      return [t % 5.3 < .16 || t % 13.7 < .16 ? 'shut' : o.look, 0]
    }
    GUESTS.push({
      step(t, dt) {
        o.born ??= t; const home = (want.owl && want.alt < 0) || t < o.stay      // in the light mode it is always day
        if (!dt || (t - o.born < 3 && !o.mode)) { if (home) { if (o.mode !== 'sit') { o.mode = 'sit'; o.t0 = t - 9 } } else if (!dt) o.mode = '' }      // whoever looks in at midnight finds it there
        if (!o.mode && home && t > o.ask) { o.ask = t + 5; if (t > o.back && may(t, SPAN + 3)) { go('in', t); o.back = 0 } }
        if (o.mode === 'sit' && t - o.t0 > 6 && t > o.ask) { o.ask = t + 20; const hunt = home && Math.random() < .009; if ((!home || hunt) && may(t, SPAN + 2, hunt ? 5 : 45)) { go('wake', t); o.back = hunt ? t + rand(35, 80) : 0 } }
        if (o.mode === 'wake' && t - o.t0 > 1.25) { go('out', t); shed(SEAT[0], SEAT[1], 12) }
        if (o.mode === 'in' && t - o.t0 > SPAN) { o.mode = 'sit'; o.t0 = t; o.fuss = 0; o.look = 'front'; o.until = t + 5; shed(SEAT[0], SEAT[1], 22); shed(SEAT[0], SEAT[1], 8, SEAT[1] + 22) }
        if (o.mode === 'out' && t - o.t0 > SPAN) o.mode = ''
        const s = t - o.t0, [pose, flip] = o.mode === 'sit' ? sit(t) : o.mode === 'wake' ? [s < .7 ? 'left' : s < .95 ? 'fold' : s < 1.1 ? 'front' : 'touch', 0] : ['', 0]
        show('owl', pose && pose + flip, () => poseOf(OWL[pose] || OWL_FLY[pose], OWL_KEY, SEAT[0], SEAT[1] + (pose === 'puff' ? -1 : 0), flip))
      },
      dots(t, out) {
        if (o.mode !== 'in' && o.mode !== 'out') return
        const u = clamp((t - o.t0) / SPAN, 0, 1), arrive = o.mode === 'in', f = arrive ? 1 - (1 - u) ** 1.6 : u ** 1.45, x = arrive ? mixf(o.x0, SEAT[0], f) : mixf(SEAT[0], o.x0, f), v = beat(o.mode, u), lift = v < 0 ? 0 : -1.6 * Math.sin(v * 6.28)
        const y = along_(arrive ? [[0, 262], [.46, 283], [.62, 276], [.80, 264], [.875, 254], [.945, 233], [1, 241]] : [[0, 241], [.035, 236], [.11, 256], [.20, 260], [.60, 276], [1, 256]], u) - lift
        if (arrive && u > .885) { const w = (u - .885) * SPAN; return loose(poseOf(OWL_FLY[w % .42 < .27 ? 'brake' : 'touch'], OWL_KEY, Math.round(x), Math.round(y)), out) }
        loose(poseOf(OWL_FLY[v < 0 && TILT[o.mode].some(q => u > q[0] && u < q[1]) ? 'bank' : wing(v)], OWL_KEY, Math.round(x) + (arrive ? 6 : -6), Math.round(y) - 6, !arrive, 'e'), out)
      }
    })
    PLAY.owl = t => { put('owl', null); o.pose = ''; o.stay = t + 90; go('in', t) }
    PLAY.owloff = t => { o.stay = 0; o.back = t + 40; go('wake', t) }
    PLAY.owlhere = t => { o.stay = t + 90; if (o.mode !== 'sit') { o.mode = 'sit'; o.t0 = t - 9; o.act = '' } }
    PLAY.owlwing = t => { o.act = 'stretch'; o.act0 = t; o.side = 0 }
    PLAY.owlpuff = t => { o.act = 'puff'; o.act0 = t }
  }

  /* ── the moose: rarely, out of the haze on the other shore, across the ice behind the jetty, and on along the lake ── */
  {
    const FAR = 300, m = { on: false, x: 0, y: 0, step: 0, tick: 0, halt: 0, had: false, crown: true, a: 0, next: null, stop: 0 }, marks = []; let cords = null
    // (snow that lies on the ice is walked over, snow on the jetty is not)
    const open_ = (x, y) => { const w = what(x, y); return (w === 7 || w === 8 || w === 9 || (w === 0 && x < 322 && y < 340)) && !cords.has(Math.floor(x) + ',' + Math.floor(y)) }
    const come = (t, crown) => { const left = ox + live.left * cols; m.stop = clamp(left + 48, 205, 276); Object.assign(m, { on: true, x: m.stop + 100, step: 0, tick: t, halt: 0, had: false, crown }) }
    const HEAD = [[.7, 'walk'], [2.6, 'up'], [7.6, 'look'], [9.4, 'up'], [10, 'walk']]
    GUESTS.unshift({
      step(t, dt) {
        cords ??= new Set(cordDots.map(d => Math.floor(d[0]) + ',' + Math.floor(d[1]))); m.next ??= t + rand(900, 5400)
        if (!dt) { m.on = false; return }
        if (!m.on && t > m.next) { m.next = t + 40; const dark = (live.alt ?? 0) < 1; if (seen(276, 30) && (dark || Math.random() < .02) && may(t, 62)) { come(t, Math.random() < ((want.month || 1) > 9 ? .6 : .2)); m.next = t + rand(4200, 8400) } }
        for (let i = marks.length - 1; i >= 0; i--) { marks[i].age += dt * (1 + 2 * air.thick); if (marks[i].age > marks[i].life) marks.splice(i, 1) }
        if (!m.on) return
        if (!m.had && m.x <= m.stop) { m.had = true; m.halt = t }
        if (m.halt) { if (t - m.halt < 10) return; m.halt = 0; m.tick = t }
        // body and hooves move together, sixteen small steps to a stride: what stands on the ice does not slide
        if (t - m.tick > 2) m.tick = t - .2      // the machine slept: it goes on from where it stood
        while (t > m.tick) {
          const deep = m.x > m.stop ? mixf(30, 4.5, (m.x - m.stop) / 100) : mixf(30, 32, Math.min(1, (m.stop - m.x) / 110)); m.deep = deep; m.y = FAR + deep
          const high = Math.max(3, Math.min(22, deep * .72)), full = high / 22; m.x -= 1.5 * full; m.step = (m.step + .5) % 8; m.tick += .118 + .014 * Math.sin(m.step * 1.57) + .02 * Math.sin(m.x * .07)
          if (m.step % 2 === 0) { const leg = [0, 6, 4, 2][m.step / 2], fore = leg === 2 || leg === 6, near = leg === 0 || leg === 2; marks.push({ x: Math.round(m.x - ((fore ? 7 : -8) + 6) * full), y: Math.round(m.y) - (near || full < .5 ? 0 : 1), wide: full > .6 ? 2 : 1, age: 0, life: rand(150, 420) }) }
        }
        if (m.x < ox - 36) m.on = false      // the side panel lets the scene through, so it walks on behind it to the very edge
      },
      dots(t, out) {
        for (const q of marks) { const l = q.age / q.life, a = q.life > 200 && l > .8 ? .2 : l > .5 ? .32 : .5; for (let i = 0; i < q.wide; i++) if (open_(q.x + i, q.y)) out.push([q.x + i - ox, q.y - oy, 1, ...ink3(0, (live.alt ?? -9) > 1 ? 3 : 5.5), i && q.wide > 1 ? a * .6 : a]) }
        if (!m.on) return
        const X = Math.round(m.x), Y = Math.round(m.y), high = clamp(Math.round(m.deep * .72), 3, 22), s = m.halt ? t - m.halt : -1, head = s < 0 ? 'walk' : HEAD.find(h => s < h[0])?.[1] || 'walk', a = Math.min(1, Math.ceil((m.deep - 3.5) / 9 * 6) / 6), far = clamp(.5 - 1.5 * (live.side ?? 0), 0, 1), KEY = (live.alt ?? -9) < 1 ? MOOSE_NIGHT : MOOSE_KEY
        const cells = mooseCells(high, m.halt ? -1 : m.step, head, m.crown, m.halt ? 0 : X - m.x)
        for (const [x, y, c] of cells) { const d = 1 - y, u = Y + d, sway = d > 3 ? [0, 1, 0, -1][u & 3] : 0; if (d > 0 && d < high * .9 && what(X - x + sway, u) === 7 && open_(X - x + sway, u)) out.push([X - x + sway - ox, u - oy, 1, ...ink3(2, c === 'a' ? 5 : 2), a * (d < high * .45 ? .20 : .10)]) }      // the ice remembers a little of it
        for (const [x, y, c] of cells) if (open_(X - x, Y + y)) { const q = KEY[c]; out.push([X - x - ox, Y + y - oy, 1, ...ink3(q[0], mixf(q[2], q[1], far)), a]) }
        if (high > 11) { const u = ((m.halt ? s - 2.9 : t) % 3.4 + 3.4) % 3.4, k = Math.floor(u / .42); if (k < 4 && (!m.halt || s > .7)) { const full = high / 22, mouth = head === 'look' ? [18, -17] : head === 'up' ? [26, -17] : [26, -13], px = Math.round(X - mouth[0] * full - (head === 'look' ? 1 : 2 + u * (m.halt ? 1.8 : .4))), py = Math.round(Y + mouth[1] * full - u * 1.6); PUFFS[k].forEach((r, j) => [...r].forEach((c, i) => { if (c === 'x' && open_(px - i, py + j)) out.push([px - i - ox, py + j - oy, 1, ...ink3(0, 10), [.5, .42, .28, .16][k]]) })) } }
      }
    })
    PLAY.moose = t => { m.shown = !m.shown; come(t, m.shown) }
  }

  /* ── two mountain hares, on a clear evening, and sooner when the moon is full: one wide curve over the ice, once round each other, then they sit and look at the night ── */
  {
    // left of the jetty where there is room for it, in a narrower window between its first two posts, in a narrow one on the ice right behind it
    const WIDE = [[159, 357], [217, 345], [265, 336], [289, 330], [265, 325], [223, 329], [191, 340], [193, 351], [211, 354]], CLOSE = [[238, 354], [276, 344], [303, 335], [320, 330], [303, 324], [278, 327], [265, 335], [272, 346], [289, 350]], NEAR = [[288, 345], [314, 338], [342, 334], [362, 335], [368, 339], [357, 343], [343, 344], [332, 345]]
    const h = { mode: '', next: null, way: null, s: 0, v: 0, u: 0, pace: 21, stay: 0, ear: 0, lean: 0, feet: null }, track = { cells: new Map(), age: 0, key: '', dots: [] }
    const rope_ = new Set(), free = (x, y) => { const w = what(x, y); return (w === 7 || w === 8 || w === 9 || (w === 0 && y < 341)) && !rope_.has(y * AW + x) }      // the posts, the snow on them and the rope are nearer than the hares
    const DRAWN = {}; for (const name in HARE) { const rows = HARE[name].replace(/^\n/, '').split('\n'), wide = rows[0].length, half = wide >> 1; DRAWN[name] = [0, 1].map(flip => rows.flatMap((r, j) => [...r].flatMap((c, i) => c === '.' ? [] : [[(flip ? wide - 1 - i : i) - half, j + 1 - rows.length, c]]))) }
    const ROUND_ = [['side', 0], ['quarter', 0], ['front', 0], ['quarter', 1], ['side', 1], ['away', 1], ['back', 0], ['away', 0]], facing = deg => ROUND_[Math.round((deg % 360 + 360) % 360 / 45) % 8]      // 0 looks right, 90 at us, 180 left, 270 away from us
    const soft = v => smooth(0, 1, v)
    // a smooth line through a few points, walked evenly; a cell into the depth is twice as far as one along the shore
    const line = pts => {
      const p = [[2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]], ...pts, [2 * pts.at(-1)[0] - pts.at(-2)[0], 2 * pts.at(-1)[1] - pts.at(-2)[1]]], out = [[...pts[0], 0]]; let from = 0
      for (let i = 1; i < p.length - 2; i++) { for (let n = 1; n <= 40; n++) { const q = n / 40, [x, y] = [0, 1].map(d => .5 * (2 * p[i][d] + (p[i + 1][d] - p[i - 1][d]) * q + (2 * p[i - 1][d] - 5 * p[i][d] + 4 * p[i + 1][d] - p[i + 2][d]) * q * q + (3 * p[i][d] - p[i - 1][d] - 3 * p[i + 1][d] + p[i + 2][d]) * q ** 3)), l = out.at(-1); out.push([x, y, l[2] + Math.hypot(x - l[0], 2 * (y - l[1]))]) } if (i === 1) from = out.at(-1)[2] }
      return { out, from, long: out.at(-1)[2], i: 0, at(s) { while (this.i < out.length - 2 && out[this.i + 1][2] < s) this.i++; const a = out[this.i], b = out[this.i + 1], q = clamp((s - a[2]) / (b[2] - a[2] || 1), 0, 1); return [mixf(a[0], b[0], q), mixf(a[1], b[1], q)] } }
    }
    const place = () => { const left = ox + live.left * cols, by = clamp(left - 177, 0, 38); return !seen(345) ? null : left <= 215 ? WIDE.map(([x, y]) => [x + by, y]) : left <= 249 ? CLOSE : left <= 310 ? NEAR : null }
    const full = () => (.5 - .5 * Math.cos(want.moon[2] * 6.28318)) * want.moon[3]
    const come = pts => { h.pace = pts === NEAR ? 13 : pts === CLOSE ? 17 : 21; h.way = line([[Math.min(ox + live.left * cols - 16, pts[0][0] - 24), pts[0][1] + 5], ...pts]); h.seat = pts.at(-1); Object.assign(h, { mode: 'in', s: 0, v: h.pace, u: 0, feet: null, stay: rand(80, 170), ear: rand(6, 9), lean: rand(4, 7) }); track.cells.clear(); track.age = 0 }
    const leave = () => { const [x, y] = h.seat; h.way = line([[x, y], [x - 16, y + 4], [x - 44, y + 6], [Math.min(ox - 28, x - 76), y + 7]]); Object.assign(h, { mode: 'out', s: 0, v: 0, u: 0, feet: null }) }
    // where the two of them are and which way each looks: [x, y, degrees]; a is on the right when they sit down, b on the left
    const pair = () => {
      const [x, y] = h.mode === 'sit' ? h.seat : h.way.at(h.s), g = h.mode === 'in' ? clamp((h.s - h.way.from) / (h.way.long - h.way.from), 0, 1) : 1, turn = 360 * soft((g - .28) / .62), rad = turn * .0174533
      const r = h.mode === 'in' ? 5.1 : h.mode === 'sit' ? 5.1 - .6 * soft((h.u - 2.7) / .9) : 4.5 + .9 * soft((h.u - 1.4) / 1), dx = r * Math.cos(rad), dy = r * .38 * Math.sin(rad), back = 1.4 * (1 - soft((g - .07) / .14))
      let a = 180 * soft((g - .14) / .12) + turn, b = turn; if (h.mode !== 'in') { const w = h.mode === 'sit' ? soft((h.u - .3) / 1.3) : 1 - soft((h.u - 1.5) / 1.1); a = 180 + 90 * w; b = h.mode === 'sit' ? 360 - 90 * w : a }
      return { g, a: [x + dx, y + dy, a], b: [x - dx, y - dy - back, b] }
    }
    const pose = (who, deg, g) => {
      const u = h.u, late = who === 'a' ? .55 : 0
      if (h.mode === 'sit' && u > 1.9 + late) return [u < 2.35 + late ? 'crouch' : who === 'b' && u > h.lean ? 'lean' : who === 'a' && (u > h.ear && u < h.ear + .18 || u > h.ear + .38 && u < h.ear + .52) ? 'ear' : 'sit', who === 'b' && u > h.lean ? 1 : 0]
      if (h.mode === 'out' && u < 1.1 + late / 2) return [u < .7 + late / 2 ? (who === 'a' && u > .3 && u < .5 ? 'ear' : 'sit') : 'crouch', 0]
      const [name, flip] = facing(deg), beat = ((h.u - late) % 2.4 + 2.4) % 2.4; return [name === 'side' && (h.mode === 'out' ? u > 2.2 : g < .14) ? (beat < .53 ? 'push' : beat < .82 ? 'stride' : name) : name, flip]
    }
    GUESTS.unshift({ dots(t, out) {      // two fine lines stay in the ice until new snow has filled them
      if (!track.cells.size) return
      const age = Math.min(3, track.age / 225 | 0), key = [track.cells.size, age, ox, oy, rampKey].join(); if (key !== track.key) { track.key = key; const c = ink3(0, 8.4), a = [.27, .20, .14, .07][age] * ((live.alt ?? -9) > 1 ? 1.3 : 1); track.dots = [...track.cells.values()].map(([x, y]) => [x - ox, y - oy, 1, ...c, a]) }
      for (const d of track.dots) out.push(d)
    } })
    GUESTS.push({
      step(t, dt) {
        h.next ??= t + (full() > .8 ? rand(300, 1500) : rand(900, 4200)); if (!dt) { h.mode = ''; return }
        if (track.cells.size && h.mode !== 'in') { track.age += dt * (.2 + 6 * air.thick); if (track.age > 900) track.cells.clear() }
        if (!h.mode) {
          if (t < h.next) return; h.next = t + 60
          if (want.hour < 16 && want.hour > 1 || live.cloud > .55 || air.thick > .25) return
          const pts = place(); if (!pts) return; if (Math.random() > .5 + .5 * full()) { h.next = t + rand(1500, 3600); return }
          if (may(t, 42)) { come(pts); h.next = t + rand(7200, 12600) } return
        }
        h.u += dt
        if (h.mode === 'sit') { if (h.u > h.ear + .6) h.ear = h.u + rand(6, 19); if (air.thick > .35) h.stay -= 3 * dt; if (h.u > h.stay) leave(); return }
        const left = h.way.long - h.s, g = clamp((h.s - h.way.from) / (h.way.long - h.way.from), 0, 1)
        const to = h.mode === 'out' ? (h.u < 2.2 ? 0 : h.pace * .95) : Math.min(h.pace * (g < .17 ? 1 + .13 * Math.sin(h.u * 2.618) : .82), Math.max(1.2, left * .62)); h.v += (to - h.v) * Math.min(1, dt / (h.mode === 'out' ? 1.3 : .5)); h.s += h.v * dt
        if (h.v > .3) { const { a, b } = pair(), feet = [a, b]; if (h.feet) feet.forEach(([x, y], i) => { const [p, q] = h.feet[i], n = Math.ceil(Math.max(Math.abs(x - p), Math.abs(y - q)) * 2); for (let j = 1; j <= n; j++) { const X = Math.round(mixf(p, x, j / n)), Y = Math.round(mixf(q, y, j / n)); if (what(X, Y) === 7) track.cells.set(Y * AW + X, [X, Y]) } }); h.feet = feet }
        if (h.mode === 'in' && left < .8) Object.assign(h, { mode: 'sit', u: 0 }); else if (h.mode === 'out' && left < 1) h.mode = ''
      },
      dots(t, out) {
        if (!h.mode) return
        rope_.clear(); for (const d of cordDots) if (d[1] > 336 && d[0] < 345) rope_.add(Math.floor(d[1]) * AW + Math.floor(d[0]))
        const two = pair(), mid = h.mode === 'sit' ? h.seat : h.way.at(h.s), hx = Math.round(mid[0]), hy = Math.round(mid[1]), light = clamp(.5 - 1.5 * (live.side ?? 0), 0, 1)
        const who = ['b', 'a'].map(n => { const [x, y, deg] = two[n], [name, flip] = pose(n, deg, two.g); return { x: hx + Math.round(x - mid[0]), y: hy + Math.round(y - mid[1]), flip, cells: DRAWN[name][flip], less: n === 'b' ? 2.2 : 0 } }); if (who[0].y > who[1].y) who.reverse()
        const tone = (q, c, less) => { const [m, l, r] = HARE_KEY[c]; return ink3(m, mixf(r, l, q) - (m ? 0 : less)) }
        for (const w of who) for (const [x, y, c] of w.cells) { const d = 1 - y, Y = w.y + d, X = w.x + x + (d > 3 ? [0, 1, 0, -1][Y & 3] : 0); if (d < 12 && Y % 5 !== 4 && what(X, Y) === 7 && free(X, Y)) out.push([X - ox, Y - oy, 1, ...tone(light, c, w.less), d < 7 ? .24 : .12]) }
        const stand = w => { const q = w.flip ? 1 - light : light; for (const [x, y, c] of w.cells) if (free(w.x + x, w.y + y)) out.push([w.x + x - ox, w.y + y - oy, 1, ...tone(q, c, w.less), 1]) }
        stand(who[0])
        if (h.mode === 'in' || (h.mode === 'sit' ? h.u < .9 : h.u > 1.6)) { const [p, q] = who, n = Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y), 1); for (let i = 0; i <= n; i++) { const f = i / n, X = Math.round(mixf(p.x, q.x, f)), Y = Math.round(mixf(p.y, q.y, f) - 6 + 1.6 * (1 - (2 * f - 1) ** 2)); if (free(X, Y)) out.push([X - ox, Y - oy, 1, ...ink3(0, f > .5 ? 11.6 : 10), 1]) } }      // paw in paw
        stand(who[1])
      }
    })
    PLAY.hares = t => { may(t, 42); come(place() || NEAR) }; PLAY.haresgo = () => { if (h.mode === 'sit') h.stay = 0 }
  }

  /* ── the stories: recorded cell by cell in the workshop. Only material, tone and warmth are stored, the light of the hour comes from the scene ── */
  {
    const books = {}, prints = [], layers = [], drawn = { rest: 0, man: '', pose: -1, from: -1, mix: 1, step: 0 }      // layers: what was left behind, each with its own age and its own way to go
    // What the snowman has been through is remembered from one day to the next: 0 none, 1 built, 2 a nose, 3 a scarf, 4 back from above, 5 the nose is gone, 6 two hares had it.
    const saga = { step: 0, at: 0, last: {}, ...(cfg.saga || {}) }, keep = () => tell({ saga: { ...saga } }), since = () => (Date.now() - saga.at) / 1000
    const inflate = async data => {
      const raw = Uint8Array.from(atob(data), c => c.charCodeAt(0)), b = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), v = new DataView(b.buffer); let p = 0
      const parts = [4, 1, 4].map(wide => { const n = v.getUint16(p, true), inks = [...Array(n)].map((_, i) => b.subarray(p + 2 + i * wide, p + 2 + (i + 1) * wide)); p += 2 + n * wide; const long = v.getUint32(p, true), at_ = p + 4; p = at_ + long; return { inks, tape: b.subarray(at_, p) } })
      return [...parts, JSON.parse(new TextDecoder().decode(b.subarray(p)))]
    }
    const open_ = name => books[name] ??= inflate(STORIES[name].data)
    const turn = l => {      // one picture on: only what changes is written down
      const num = () => { let v = 0, s = 0, c; do { c = l.tape[l.p++]; v += (c & 127) * 2 ** s; s += 7 } while (c > 127); return v }
      let i = 0; for (let n = num(); n > 0; n--) { i += num(); const run = num(), ink = num(); for (let k = (run >> 1) + 1; k > 0; k--, i++) { if (ink) l.cells.set(i, l.inks[ink - 1]); else l.cells.delete(i); l.born?.set(i, l.i); l.hit?.(i) } } l.i++
    }
    const fresh = (l, born) => ({ ...l, p: 0, i: 0, cells: new Map(), born: born ? new Map() : null }), grain = k => hash2(k % AW, k / AW | 0)
    // It begins when somebody can be seen in this window and ends when the last one has left it. What stands there from the first picture on comes before them.
    // The swans pass before the moon of this hour, wherever it stands. So they are recorded without the wood, and it is put before them here: gaps too narrow for a bird count as closed.
    let wood = null
    const woods = () => {
      if (wood) return wood; const H = 300; let a = new Uint8Array(AW * H); for (let i = 0; i < a.length; i++) a[i] = what(i % AW, i / AW | 0) !== 8 ? 1 : 0
      for (let n = 0; n < 2; n++) { const b = a.slice(); for (let y = 1; y < H - 1; y++) for (let x = 440; x < AW - 1; x++) { const i = y * AW + x; if (!a[i] && a[i - 1] + a[i + 1] + a[i - AW] + a[i + AW] + a[i - AW - 1] + a[i - AW + 1] + a[i + AW - 1] + a[i + AW + 1] > 4) b[i] = 1 } a = b }
      for (let y = 0; y < H; y++) { let last = -1; for (let x = 722; x < AW; x++) if (a[y * AW + x]) { if (last > 0 && x - last <= 15) a.fill(1, y * AW + last, y * AW + x); last = x } }
      return wood = a
    }
    const FILM_MOON = [372, 132], onto = q => { const d = [Math.round(stars[0] - .5) - FILM_MOON[0], Math.round(stars[1] - .5) - FILM_MOON[1]]; return q.moon ? d : [0, 0] }
    const moonrise = () => want.moon[3] > .8 && .5 - .5 * Math.cos(want.moon[2] * 6.28318) > .35 && stars[0] > ox + live.left * cols + 50 && stars[0] < 520 && stars[1] > oy + 14 && stars[0] - FILM_MOON[0] < ox + live.left * cols
    const aloft_ = (cells, [dx, dy]) => {      // moved, cut by the wood, without the crumbs that would be left between two branches
      const w = woods(), out = new Map(); let cut = 0
      for (const [k, ink] of cells) { const x = k % AW + dx, y = (k / AW | 0) + dy; if (x < 0 || x >= AW || y < 0 || y >= 300) continue; if (w[y * AW + x]) cut++; else out.set(y * AW + x, ink) }
      if (!cut) return out; const open = new Set(out.keys())
      while (open.size) { const a = open.values().next().value, all_ = [a]; open.delete(a); for (let i = 0; i < all_.length; i++) for (const d of [-1, 1, -AW, AW, -AW - 1, -AW + 1, AW - 1, AW + 1]) if (open.delete(all_[i] + d)) all_.push(all_[i] + d); if (all_.length < 9) for (const k of all_) out.delete(k) }
      return out
    }
    const span = (q, folk, ground, glow, [dx, dy]) => {
      let stir = false; const e = { ...fresh(ground), hit: k => { stir ||= din(k) } }, f = fresh(folk, true), g = fresh(glow), l_ = ox + live.left * cols, r_ = ox + (1 - live.right) * cols, w = q.moon ? woods() : null, low_ = oy + rows * (1 - (1 - want.floor) * .31), din = k => { const x = k % AW + dx; return x >= l_ && x < r_ && (k / AW | 0) + dy < low_ &&      /* below that lies the bar of the app */ !(w && w[((k / AW | 0) + dy) * AW + x]) && !(q.ghost && what(x, k / AW | 0) !== 8) }; let a = -1, b = 0, sum = 0, all_ = 0, first = null
      for (let i = 0; i < q.n; i++) {
        turn(f); turn(g); stir = false; turn(e); let any = false, n = 0; const size = f.cells.size + g.cells.size
        if (i % 6 === 0) { for (const l of [f, g]) for (const k of l.cells.keys()) if (din(k)) n++; sum += n; all_ += size; any = n > 0 } else { for (const l of [f, g]) { for (const k of l.cells.keys()) if (din(k)) { any = true; break } if (any) break } }
        any ||= i > 0 && stir      // a shadow under the ice, a crack that closes: they belong to it too
        if (any) { if (a < 0) { a = i; first = new Map(f.cells) } b = i }
        if (first && i === a + 14) for (const k of first.keys()) if (q.moon || f.born.get(k) > 0) first.delete(k)      // whoever moved by then is no thing
      }
      return a < 0 ? null : { from: Math.max(0, a - 2), end: Math.min(q.n, b + 4), props: first || new Map(), share: sum / Math.max(1, all_) }
    }
    const MAN = k => { const x = k % AW, y = k / AW | 0; return x > 690 && x < 722 && y > 280 && y < 314 }, FOX = (k, m) => { const x = k % AW, y = k / AW | 0; return m === 4 && Math.abs(x - cfg.den[0]) < 12 && y > cfg.den[1] - 15 && y <= cfg.den[1] + 1 }
    const world = new Map(), same_ = (a, b) => a && b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2], CAT = (k, m) => { const x = k % AW, y = k / AW | 0; return m === 4 && x > 662 && x < 692 && y > 262 && y < 284 }, NEST = k => { const x = k % AW, y = k / AW | 0; return x > cfg.den[0] - 22 && x < cfg.den[0] + 10 && y > cfg.den[1] - 20 }
    inflate(WORLD).then(([folk]) => { const f = fresh(folk); turn(f); for (const e of f.cells) world.set(...e); put('world', paint_(world)) })      // the gnome's door, the bough, the hole of the bird house: they are there every day, not only for their story
    inflate(TREE).then(([folk]) => { if (!saga.tree || Date.now() - saga.tree > 2592e5) return; const f = fresh(folk); turn(f); layers.push({ cells: new Map(f.cells), kind: 'room', by: 'baum', age: 0, stay: 0 }) })
    const things = (cells, q) => { for (const [k, ink] of cells) if (q.man && MAN(k) || q.away?.includes('fox') && FOX(k, ink[0])) cells.delete(k); return cells }
    const paint_ = (cells, keep_) => { const out = []; for (const [k, [m, q, w]] of cells) if (!keep_ || keep_(k)) out.push([k % AW, k / AW | 0, q, q, m === 4 ? 0 : w, m, .5]); return out }
    // the ground under them: darker by a shadow, printed by a foot, warmer by a lantern
    const floor_ = (marks, lamps) => {
      const g = new Map(), dark = clamp(1 - ramp.day * 1.4, 0, 1); for (const [k, v] of marks) g.set(k, [v, 0])
      if (dark) for (const [lx, ly, rad, st] of lamps) for (let y = Math.round(ly - rad / 2); y <= ly + rad / 2; y++) for (let x = lx - rad; x <= lx + rad; x++) {
        let q = 1 - Math.hypot((x - lx) / rad, (y - ly) * 2 / rad); if (q <= 0 || x < 0 || x >= AW || y < 0 || y >= AH) continue
        q += (worn[0][at(x, y) + (x > lx ? 0 : 1)] / 17 - 8) * .055 + (Math.floor(x / 3) * 7 + y * 5) % 9 * .012      // light catches on the ridges and leaves the hollows blue
        const w = (q > .62 ? 1 : q > .36 ? .55 : q > .2 ? .22 : 0) * st / 10 * dark, k = y * AW + x, had = g.get(k); if (w && (!had || had[1] < w)) g.set(k, [had ? had[0] : 0, w])
      }
      const out = []; for (const [k, [v, w]] of g) { const x = k % AW, y = k / AW | 0, j = at(x, y), m = Math.floor(worn[1][j] % 100 / 10), own = worn[0][j + 2] / 28, soft = m === 0 || m === 7; if (soft || w && m < 7) out.push([x, y, worn[0][j] / 17 + (soft ? v : 0), worn[0][j + 1] / 17 + (soft ? v : 0), Math.max(own, Math.min(4.6, own + w)), m, worn[1][j + 1] / 255]) }
      return out
    }
    // what they left behind: prints fill up, a heap or a hole snows in grain by grain
    const faint = () => { const sum = new Map(); for (const p of prints) { const f = p.age / 90; for (const [k, v] of p.cells) { const q = Math.sign(v) * Math.floor(Math.abs(v) * (1 - f) + (k * 7 % 11) / 11); if (q) sum.set(k, (sum.get(k) || 0) + q) } } return [...sum] }
    // Things go the way such things go. Snow and ice snow in. What lies on the sleeping fox stays until it gets up, slides down and snows in there. What stands in a room stays until the lights go out.
    const slide_ = cells => {      // where each cell comes to lie: straight down, three rows pressed into one
      const cols_ = new Map(); let foot = 0; for (const k of cells.keys()) { const x = k % AW, y = k / AW | 0; foot = Math.max(foot, y); if (!cols_.has(x)) cols_.set(x, []); cols_.get(x).push(y) }
      const to = new Map(); for (const [x, ys] of cols_) ys.sort((a, b) => b - a).forEach((y, i) => to.set(y * AW + x, foot - (i / 3 | 0))); return to
    }
    const rest_ = (t, dt) => {
      if (!prints.length && !layers.length) { if (on.rest) put('rest', null); return }
      for (const p of prints) p.age += dt * (1 + 6 * air.thick); for (let i = prints.length; i--;) if (prints[i].age > 90) prints.splice(i, 1)
      const f = life.fox, up = !(tale.away.includes('fox')) && (!f.lies || f.now && /stand|crouch|stretch/.test(f.now.pose)), lights = Math.max(1 - clamp((lateOf(want.hour ?? 20) - .90) / .08, 0, 1), live.work); let quick = false
      for (const l of layers) {
        if (l.kind === 'fox') { if (up) { l.kind = 'snow'; l.age = 0; l.stay = 60; l.fall = 0; l.to = slide_(l.cells) } else continue }
        if (l.kind === 'room') { if (pause.long && Date.now() - saga.tree > 2592e5) { l.gone = true; saga.tree = 0; keep() } continue }      // nobody clears a tree away overnight: it stands for days and goes while nobody looks
        if (l.kind === 'tool') { if (lights < .06) { l.kind = 'snow'; l.age = 0 } continue }      // a shovel does not snow in: it leans there until the house has gone to bed
        if (l.fall < 1) { l.fall = Math.min(1, l.fall + dt / .5); quick = true; if (l.fall === 1) { const m = new Map(); for (const [k, ink] of l.cells) m.set(l.to.get(k) * AW + k % AW, ink); l.cells = m; l.to = null } continue }
        l.age += dt; if (l.age > l.stay + 150) l.gone = true
      }
      for (let i = layers.length; i--;) if (layers[i].gone) layers.splice(i, 1)
      if (t < drawn.rest && !quick) return; drawn.rest = t + 2.5; const out = floor_(faint(), [])
      for (const l of layers) { const u = clamp((l.age - l.stay) / 150, 0, 1); for (const [k, [m, q, w]] of l.cells) if (l.kind !== 'snow' || grain(k) >= u) out.push([k % AW, l.to ? Math.round(mixf(k / AW | 0, l.to.get(k), l.fall ** 2)) : k / AW | 0, q, q, m === 4 ? 0 : w, m, .5]) }
      put('rest', out)
    }
    // the snowman between his stories. When nobody looks he turns his head, and one day the snow has him back.
    let poses = null; inflate(SNOWMAN.data).then(([folk, ground]) => { const f = fresh(folk), g = fresh(ground); poses = [...Array(SNOWMAN.n)].map(() => { turn(f); turn(g); return [new Map(f.cells), new Map(g.cells)] }) })
    const stand_ = (dt = 0) => {
      const s = saga.step, late = since(), busy = tale.on && STORIES[tale.on.name].man && !STORIES[tale.on.name].apart; if (!poses) return
      if (s === 4 && late > 1200) { saga.step = 3; saga.back = 1; keep() }
      const sink_ = s === 6 || s === 5 && late > 5 * 3600 ? Math.floor(Math.max(0, late - (s === 6 ? 900 : 5 * 3600)) / 60) : 0; drawn.sink = drawn.sink === undefined || pause.long ? sink_ : sink_ < drawn.sink ? sink_ : Math.min(sink_, drawn.sink + dt / 5); const sink = Math.floor(drawn.sink); if (sink > 21) { saga.step = 0; saga.back = 0; saga.at = Date.now(); drawn.sink = 0; keep() }
      const pose = tale.ask?.pose >= 0 && !(tale.ask.wait > 14) ? tale.ask.pose : [-1, 0, 2, 4, 7, 6, 6][s], key = busy || !saga.step ? '' : pose + '/' + sink
      if (!key) { if (drawn.man) put('man', null); drawn.man = ''; drawn.pose = -1; return }
      if (pose !== drawn.pose) { drawn.from = drawn.pose; drawn.mix = drawn.from < 0 ? 1 : 0; drawn.slow = drawn.from === 7 ? 40 : 1.5; drawn.pose = pose }      // the wind carries one look away and leaves the other; the feelers go slowly
      if (drawn.mix < 1) drawn.mix = Math.min(1, drawn.mix + dt / drawn.slow); const step = Math.floor(drawn.mix * 16), key_ = key + '/' + step; if (key_ === drawn.man) return; drawn.man = key_
      const [now_, ground] = poses[pose], folk = new Map(); if (step > 15) for (const e of now_) folk.set(...e); else { for (const [k, ink] of now_) if (same_(poses[drawn.from][0].get(k), ink) || grain(k) < step / 16) folk.set(k, ink); for (const [k, ink] of poses[drawn.from][0]) if (!folk.has(k) && grain(k) >= step / 16) folk.set(k, ink) }
      put('man', [...floor_([...ground].map(([k, [v]]) => [k, v - 8]), []), ...paint_(folk).filter(c => c[1] + sink <= 312).map(([x, y, ...c]) => [x, y + sink, ...c])])
    }
    const begin = (name, s, book) => {
      const [folk, ground, glow, lamps] = book, q = STORIES[name]; tale.away = q.away || []; tale.ask = null
      tale.on = { name, by: s.by, ghost: q.ghost, n: q.n, ms: q.ms, end: s.end, i: -1, from: now() - s.from * q.ms / 1000, folk: fresh(folk, true), ground: fresh(ground), glow: fresh(glow), lamps, sparks: [] }
    }
    // Before it starts everybody has to be in his place: the fox lies down, the cat leaves the window, the snowman looks the right way, and what must be there already snows into being.
    const ask = async (name, wait = STORIES[name].prep ?? 20) => {
      if (tale.on || tale.ask) return; const q = STORIES[name], a = tale.ask = { name, wait: 1e9, pose: q.man ? q.man[2] : -1 }
      const book = await open_(name), by = onto(q), s = span(q, book[0], book[1], book[2], by); if (tale.ask !== a) return
      if (!s || wait > 1 && s.share < (q.moon ? .4 : .6)) { tale.ask = null; plan.no[name] = plan.tick; plan.next = Math.min(plan.next, now() + 2); return }
      things(s.props, q); s.by = by; Object.assign(a, { s, book, wait, whole: wait, shown: -1, patience: 120 })
    }
    const ready = (t, dt) => {
      const a = tale.ask; if (!a.s) return; const q = STORIES[a.name], f = life.fox, foxy_ = q.away?.includes('fox'), cat = q.away?.includes('cat'); a.wait -= dt; a.patience -= dt
      if (cat && life.cat.in && !life.cat.now && !life.cat.todo.length) life.cat.call = 'cat'
      if (a.s.props.size) { const u = clamp((a.whole * .8 - a.wait) / Math.max(.1, a.whole * .7), 0, 1), step = Math.floor(u * 12); if (step !== a.shown) { a.shown = step; const ys = [...a.s.props.keys()].map(k => k / AW | 0), top = Math.min(...ys), high = Math.max(...ys) - top + 1, at_ = k => { const v = ((k / AW | 0) - top + grain(k)) / (high + 1); return q.grow === 'top' ? v : q.grow === 'foot' ? 1 - v : grain(k) }; put('tale', paint_(a.s.props, k => same_(world.get(k), a.s.props.get(k)) || at_(k) < step / 12)) } }
      if (a.wait > 0) return
      if (foxy_ && !(f.lies && !f.now && !f.todo?.length) || cat && life.cat.in || foxy_ && layers.some(l => l.kind === 'fox')) { if (a.patience < 0) { tale.ask = null; put('tale', null); plan.no[a.name] = plan.tick; plan.next = t + 30 } return }
      begin(a.name, a.s, a.book)
    }
    const over = (t, s) => {
      const q = STORIES[s.name]; if (s.ground.cells.size) prints.push({ cells: new Map([...s.ground.cells].filter(([k, ink]) => s.still?.get(k) !== ink).map(([k, [v]]) => [k, v - 8])), age: 0 })
      const stay = new Map(); for (const [k, ink] of s.folk.cells) if (!q.moon && s.folk.born.get(k) <= s.i - 14 && !ink[3]) stay.set(k, ink); things(stay, q); drawn.rest = 0
      for (const [k, ink] of stay) if (same_(world.get(k), ink) || q.away?.includes('cat') && CAT(k, ink[0])) stay.delete(k)      // what is always there, and she who sits there anyway
      const mine = new Map(), snow = new Map(); for (const [k, ink] of stay) (q.leave === 'fox' && NEST(k) || q.leave === 'room' && k / AW < 288 || q.leave === 'tool' && ink[0] !== 0 && k / AW > 278 ? mine : snow).set(k, ink)
      if (mine.size) layers.push({ cells: mine, kind: q.leave, by: s.name, age: 0, stay: 0 }); if (snow.size) layers.push({ cells: snow, kind: 'snow', age: 0, stay: q.stay ?? 40 })
      if (q.leave === 'room') saga.tree = Date.now()
      if (q.leave === 'room') Object.assign(life.cat, { in: true, todo: [], now: null, until: t + 60 })
      if (q.man) { saga.step = q.man[1]; saga.at = Date.now() } saga.last[s.name] = Math.round(Date.now() / 1000); keep()
      tale.on = null; tale.away = []; rest_(t, 0); stand_(); tale.off = 2; plan.next = t + rand(170, 380) * (plan.fresh > 9 ? 1.25 : plan.fresh > 4 ? 1.7 : 2.4)      // when nearly everything has been told, the lake rests longer
    }
    /* What comes next: by the light, by the hour, by what has happened to the snowman, and never what has just been seen. */
    const plan = { next: null, no: {}, tick: 0, busy: 0, fresh: 9 }
    const choose = () => {
      const h = want.hour, a = live.alt ?? 0, bright = a > 0, part = !bright && a <= -9 ? 'n' : h > 9.2 && h < 14.6 ? 'd' : 'u', awake = h > 6.5 && h < 22.8, ago = n => Date.now() / 1000 - (saga.last[n] || 0), rest = q => (q.rare ?? 1) < .2 ? 72 : q.rare ? 6 : 3; plan.tick++      // hours before the same thing may be told again
      const may_ = Object.keys(STORIES).filter(n => { const q = STORIES[n]; return (q.when.includes(part) || bright && q.man && n !== 'ufo') && (!q.folk || awake) && (!q.clear || live.cloud < .55 && air.thick < .15) && (!q.moon || moonrise()) && (!q.away?.includes('fox') || want.fox && life.fox.warm) && !(plan.no[n] > plan.tick - 6)
        && (q.man ? saga.step === q.man[0] && since() > (q.after || 25) * 60 && !(n === 'ufo' && saga.back) : ago(n) > rest(q) * 3600) && !layers.some(l => l.by === n && l.kind !== 'snow') })
      const pool = may_; plan.fresh = pool.length; if (!pool.length) return null
      const heavy = pool.map(n => (STORIES[n].rare ?? 1) * (STORIES[n].man ? 2.5 : 1) * (ago(n) > 72000 ? 1.6 : 1)); let r = Math.random() * heavy.reduce((s, v) => s + v, 0); return pool[heavy.findIndex(v => (r -= v) <= 0)] ?? pool[0]
    }
    // A whale of light: only his shape is recorded. The threads that rise from his back, the shimmer that runs through him and his soft going from one stroke to the next are made here, out of the stuff of the aurora.
    const spirit = (s, t, out) => {
      const w = want.words, c_ = k / dpr, u = clamp((t - s.from) * 1000 / s.ms - s.i, 0, 1), was = s.was || s.glow.cells, quiet_ = (x, y) => w && x > w[0] / c_ - 3 && x < (w[0] + w[2]) / c_ + 3 && y > w[1] / c_ - 2 && y < (w[1] + w[3]) / c_ + 2 ? .5 : 1, clear_ = (x, y) => what(x, y) === 8 && Math.hypot(x + .5 - stars[0], y + .5 - stars[1]) > 11.2, lay = (x, y, r, g, b, a) => { a = Math.round(a * quiet_(x - ox, y - oy) * 11) / 11; if (a > .05 && clear_(x, y)) out.push([x - ox, y - oy, 1, r, g, b, a]) }
      const run = x => { const a = x >> 1; return .5 + .5 * Math.sin(a * 1.7 + 2.4 * Math.sin(a * .29 + t * .45) - t * .5) }, thin = x => .62 + .38 * run(x) * (.55 + .45 * hash2(x >> 1, 7))
      const body = (x, y, [r, g, b, a], share) => { const deep = clamp((y - (s.top.get(x) ?? y)) / 34, 0, 1), rim = a > 6; lay(x, y, r / 15 * (rim ? 1 : 1 - .30 * deep), g / 15 * (rim ? 1 : 1.06 - .26 * deep), b / 15 * (rim ? 1 : 1.04 - .10 * deep), a / 7 * share * (rim ? .94 : thin(x) * (1 - .34 * deep))) }
      for (const [i_, ink] of s.glow.cells) { if (i_ >= 300 * AW) continue; const had = was.get(i_); body(i_ % AW, i_ / AW | 0, had ? [0, 1, 2, 3].map(i => mixf(had[i], ink[i], u)) : ink, had ? 1 : u) }
      for (const [i_, ink] of was) if (i_ < 300 * AW && !s.glow.cells.has(i_)) body(i_ % AW, i_ / AW | 0, ink, 1 - u)
      const step_t = clamp(t - (s.spun ?? t), 0, .2) * 30; s.spun = t; s.threads ??= new Map()      // threads grow and shrink, none stands there at once
      for (const x of new Set([...s.top.keys(), ...s.threads.keys()])) {
        const a = x >> 1, wave = .5 + .5 * Math.sin(a * .40 + t * .24 + 1.8 * Math.sin(a * .14 - t * .13)), top = s.top.get(x), goal = top === undefined ? 0 : (2 + 24 * wave ** 3 * (.4 + .6 * hash2(a, 3)) + 6 * hash2(a, 9)) * clamp(tale.lift * 1.4, 0, 1)
        const th = s.threads.get(x) || { y: top, h: 0 }; th.h += clamp(goal - th.h, -step_t, step_t); if (top !== undefined) th.y = top; if (top === undefined && th.h < .5) { s.threads.delete(x); continue } s.threads.set(x, th); const y = th.y, h = Math.round(th.h)
        for (let v = 1; v <= h; v++) { const f = 1 - v / (h + 1); lay(x, y - v, .16 + .10 * f, .46 + .24 * f, .47 + .09 * f, .62 * f ** 1.15 * thin(x)) }
      }
    }
    GUESTS.push({ step(t, dt = 0) {
      plan.next ??= t + rand(45, 110); rest_(t, dt); stand_(dt); pause.long = false; { const act = !!(tale.on || tale.ask?.s || t < (quiet.act || 0)); if (act !== drawn.act) tell({ busy: drawn.act = act }) } { const g = tale.on?.ghost && (t - tale.on.from) * 1000 / tale.on.ms < tale.on.n - 90 ? .95 : 0; tale.lift += clamp(g - tale.lift, -dt * .12, dt * .16) }      // the aurora swells before it takes a shape
      if (want.work && !plan.busy && plan.next < t + 170) plan.next = Math.min(plan.next, t + rand(3, 9)); plan.busy = want.work      // a question has just been sent: that is when he looks up
      if (tale.ask) ready(t, dt)
      const s = tale.on; if (s || tale.ask?.s) tale.off = 0; else if (tale.off && !--tale.off) put('tale', null)      // the last picture stays until the fox and the cat are drawn in their places again
      if (!s) { if (!tale.ask && t > plan.next && !cfg.still && air.thick < .5) { const n = choose(); plan.next = t + 40; if (n && may(t, 20 + STORIES[n].n * STORIES[n].ms / 1000, 20)) ask(n) } return }
      const wide = [live.left, live.right, cols, ox].join(); if (s.wide !== wide) { if (s.wide && (Math.abs(live.left - s.was_[0]) + Math.abs(live.right - s.was_[1]) > .004 || cols !== s.was_[2])) s.end = s.n; s.wide = wide; s.was_ = [live.left, live.right, cols] }      // the window has grown: whoever stands there now walks on to the end
      const i = Math.floor((t - s.from) * 1000 / s.ms); if (i >= s.end) { over(t, s); return }
      if (i <= s.i) return; if (s.ghost) s.was = new Map(s.glow.cells); for (; s.i < i; s.i++) { turn(s.ground); turn(s.folk); turn(s.glow) }
      s.still ??= new Map([...s.ground.cells].filter(([k]) => STORIES[s.name].away?.includes('fox') && Math.abs(k % AW - cfg.den[0]) < 20 && k / AW > cfg.den[1] - 6))      // the sleeping fox has no shadow of its own here, so none may spring up under it
      const out = floor_([...s.ground.cells].filter(([k, ink]) => s.still.get(k) !== ink).map(([k, [v]]) => [k, v - 8]), s.lamps[i] || []); s.sparks = []
      for (const [k, [m, q, w, d]] of (STORIES[s.name].moon ? aloft_(s.folk.cells, s.by) : s.folk.cells)) d ? s.sparks.push([k % AW, k / AW | 0, 1, ...ink3(m, q, w), 1 - d / 4]) : out.push([k % AW, k / AW | 0, q, q, m === 4 ? 0 : w, m, .5])
      if (s.ghost) { s.top = new Map(); for (const k of s.glow.cells.keys()) { const x = k % AW, y = k / AW | 0; if (y < 300 && !(s.top.get(x) <= y)) s.top.set(x, y) } }
      for (const [k, [r, g, b, a]] of s.glow.cells) if (!s.ghost || k >= 300 * AW) s.sparks.push([k % AW, k / AW | 0, 1, r / 15, g / 15, b / 15, a / 7])
      put('tale', out)
    }, dots(t, out) { if (!tale.on) return; if (tale.on.ghost) spirit(tale.on, t, out); for (const [x, y, ...ink] of tale.on.sparks) out.push([x - ox, y - oy, ...ink]) } })
    for (const name in STORIES) PLAY[name] = t => { const q = STORIES[name]; may(t, q.n * q.ms / 1000); tale.on = tale.ask = null; tale.away = []; put('tale', null); if (q.man) { saga.step = q.man[0]; saga.at = Date.now() } ask(name, 1) }
    PLAY.story = t => { plan.next = t }; PLAY.gone = () => { layers.length = prints.length = 0; drawn.rest = 0; put('rest', null) }
  }

  /* ── two bullfinches by day: in from the edge of the picture in the morning, away again before dark ── */
  {
    const born = { t: null }, B = life.birds, rim = right => right ? ox + (1 - live.right) * cols + 9 : ox + live.left * cols - 9
    const day_ = () => want.hour > 8.4 && want.hour < 16 && live.alt > -5
    const spots = (b, other) => perches().filter(p => !(b.kind === 'he' && p[0] === cfg.boat[0]) && !(other.at && Math.abs(other.at[0] - p[0]) < 8) && !(b.at && b.at[0] === p[0]))
    const fly = (b, t, from, to, gone) => { const far = Math.hypot(to[0] - from[0], to[1] - from[1]); b.fly = { t0: t, from, to, gone, T: .8 + far / 78, arc: Math.min(24, 5 + far * .13), beats: Math.max(1, Math.round(far / 38)) }; b.at = null; b.act = ''; b.face = to[0] > from[0] ? 0 : 1 }
    const settle = (b, t, p) => { b.fly = null; b.at = [p[0], p[1]]; b.off = 0; b.act = ''; b.then = t + rand(.8, 2); b.next = t + rand(16, 55) }
    const arrive = (b, t, other) => { const all = spots(b, other); if (!all.length) return; const p = all[Math.random() * all.length | 0], right = Math.random() < .6; fly(b, t, [rim(right), rand(214, 246)], p) }
    // what it does while it sits: [drawing, turned round, up, along]
    const pose = (b, t) => {
      const s = t - b.act0
      if (b.act === 'peck') { if (s < b.long) return ['peck sit'.split(' ')[+(s % .46 > .2)], 0, 0, 0] }
      else if (b.act === 'preen') { if (s < b.long) return [s % .9 < .62 ? 'preen' : 'sit', 0, 0, 0] }
      else if (b.act === 'fluff') { if (s < b.long) return ['fluff', 0, 0, 0] }
      else if (b.act === 'hop') { if (s < .07) return ['hop', 0, 0, 0]; if (s < .19) return ['hop', 0, -2, b.step >> 1]; b.off += b.step }
      if (b.act) { b.act = ''; b.then = t + rand(.5, 3.2) }
      if (t > b.then) {
        const r = Math.random(); b.act0 = t
        if (r < .34) { const way = b.off > 0 ? -1 : b.off < 0 ? 1 : Math.random() < .5 ? -1 : 1; b.face = way > 0 ? 0 : 1; b.step = way * 2; b.act = 'hop' } else if (r < .62) { b.act = 'peck'; b.long = .46 * (2 + (Math.random() * 3 | 0)) } else if (r < .8) { b.act = 'preen'; b.long = rand(1.6, 3.4) } else if (r < .87) { b.act = 'fluff'; b.long = rand(3, 7) } else { b.face = 1 - b.face; b.then = t + rand(.7, 3) }
      }
      return ['sit', 0, 0, 0]
    }
    GUESTS.push({
      step(t, dt) {
        born.t ??= t; const off = STORIES[(tale.on || tale.ask)?.name]?.away?.includes('finch'), day = !off && (day_() || t < (born.stay || 0))      // three of their kind have business at the feeder: these two make room
        B.forEach((b, i) => {
          const other = B[1 - i], name = 'bird' + i; life[name] ??= { pose: '' }
          if (!dt || t - born.t < 3) { if (!b.fly && !b.at && day) { const all = spots(b, other); if (all.length) settle(b, t, all[Math.random() * all.length | 0]) } else if (!dt && !day) b.at = b.fly = null }
          if (b.fly && t - b.fly.t0 >= b.fly.T) { const f = b.fly; if (f.gone) { b.fly = null; b.next = t + 4 } else { settle(b, t, f.to); if (f.to[0] !== cfg.log[0]) shed(f.to[0], f.to[1], 9) } }
          else if (!b.fly && !b.at && day && t > b.next) arrive(b, t, other)
          else if (b.at && (t > b.next || (!day && t > b.then && !b.act))) {
            const from = [b.at[0] + (b.off || 0), b.at[1]]
            if (!day) { fly(b, t, from, [rim(b.at[0] > 560), rand(206, 240)], true); if (other.at) other.then = t + rand(.7, 2.2) }
            else { let all = spots(b, other); if (b.follow && other.at) all = all.sort((p, q) => Math.abs(p[0] - other.at[0]) - Math.abs(q[0] - other.at[0])).slice(0, 1); b.follow = false; if (all.length) { fly(b, t, from, all[Math.random() * all.length | 0]); if (other.at && Math.random() < .45) { other.next = t + b.fly.T + rand(.5, 2); other.follow = true } } else b.next = t + 9 }
          }
          if (!b.at) return show(name, '')
          const [p, turn, up, along] = pose(b, t), x = b.at[0] + b.off + along; show(name, [p, b.face, up, x, b.at[1]].join(), () => poseOf(FINCH[p], FINCH_KEYS[b.kind], x, b.at[1] + 1 + up, b.face, '-'))
        })
      }
    })
    PLAY.birds = t => { born.stay = t + 120; B.forEach((b, i) => { put('bird' + i, null); (life['bird' + i] ??= {}).pose = ''; b.at = b.fly = null; b.next = t + i * 1.6 }) }
    PLAY.birdsoff = t => { born.stay = 0; for (const b of B) if (b.at) { fly(b, t + rand(0, 1.5), [b.at[0] + b.off, b.at[1]], [rim(b.at[0] > 560), rand(206, 240)], true); b.next = t + 60 } }
  }
  // The sleigh. A few evenings before Christmas it may come by once, on Christmas Eve now and then until after midnight. Far off, without a sound.
  const sled = { t0: -1, dir: 1, done: '', key: '', key2: 0, since: 0, marks: [] }
  const grid_ = art_ => art_.replace(/^\n/, '').split('\n').flatMap((row, j) => [...row].flatMap((c, i) => c === '.' ? [] : [[i, j, c]])), SLED_ = grid_(SLED), DEER_ = GALLOP.map(legs => grid_(DEER + legs)), LONG = 92
  const evening = () => {      // the hours of this evening at which it comes, the same in every window
    let d = want.date, h = want.hour; if (want.month !== 12) return null; if (d === 25 && h < 1) { d = 24; h += 24 } if (d < 20 || d > 24) return null
    const seed = d + 31 * (new Date().getFullYear() % 97), key = seed + ''; if (sled.key !== key) { sled.key = key; sled.marks = []; if (d < 24) sled.marks.push(17 + 5.5 * chance(seed)); else for (let m = 16.1 + .5 * chance(seed), i = 1; m < 24.8; m += (40 + 30 * chance(seed + i++ * 7)) / 60) sled.marks.push(m) }
    return [d, h, sled.marks.findLast(m => m <= h && h - m < .25)]
  }
  const setOff = t => {
    // over the moon if it stands well, on one side down to where the sky is lighter, on the other behind the tips of the firs
    const left = ox + live.left * cols; let tip = [582, 77]; for (let x = 470; x < 610; x += 2) { let y = 0; while (y < 200 && what(x, y) === 8) y++; if (y < tip[1]) tip = [x, y] }
    const up = want.moon[3] > .3 && stars[0] > left + 40 && stars[0] < tip[0] - 60 && stars[1] > oy + 16, mx = up ? stars[0] : mixf(left, tip[0], .45), my = up ? stars[1] - 1 : Math.max(oy + 34, tip[1] - 12)
    Object.assign(sled, { t0: t, dir: Math.random() < .6 ? 1 : -1, mx, my, bend: clamp((tip[1] + 11 - my) * (300 / (tip[0] - mx)) ** 2, 7, 60), dip: 105, x0: ox - LONG, x1: ox + cols + LONG, seed: Math.random() * 99 })
  }
  const sledY = x => sled.my + (x < sled.mx ? sled.dip : sled.bend) * ((x - sled.mx) / 300) ** 2 + 1.5 * Math.sin(x * .019 + sled.seed) - 1.5 * Math.sin(sled.mx * .019 + sled.seed)
  const sledX = u => 13.5 * u + 2.6 * Math.sin(u * .37 + sled.seed) + 1.1 * Math.sin(u * .91)
  PLAY.sleigh = t => { may(t, 74, 40); setOff(t) }
  GUESTS.push({
    step(t) {
      if (sled.t0 >= 0) { if (sledX(t - sled.t0) > sled.x1 - sled.x0) sled.t0 = -1; return }
      const e = evening(); if (!e || e[2] === undefined || live.lamp < .9 || sled.done === e[0] + '/' + e[2]) return
      if (e[0] < 24 && (live.cloud > .62 || air.thick > .4)) return
      if (sled.key2 !== e[2]) { sled.key2 = e[2]; sled.since = t }
      for (let s = 0; s < 70; s += 2) if (gust(t + s) > .4 + (t - sled.since) / 400) return      // it waits for calmer air, but not for ever
      if (may(t, 74, 60)) { sled.done = e[0] + '/' + e[2]; setOff(t) }
    },
    dots(t, out) {
      if (sled.t0 < 0) return
      const u = t - sled.t0, d = sled.dir, head = Math.floor(sledX(u)), pale = mixf(1, .62, ramp.day) * (1 - .62 * clamp(air.thick * 1.3, 0, 1)) * (want.talk ? .7 : 1), c_ = k / dpr, text = want.words, moonlit = ramp.dark > .5 && want.moon[3] > .3 && Math.abs(want.moon[2] - .5) < .3 && air.thick < .5
      const X = along => d > 0 ? sled.x0 + along : sled.x1 - along, hush = !text ? 1 : (() => { const x = X(head - 44) - ox, y = sledY(X(head - 44)) - oy, dx = Math.max(text[0] / c_ - x, x - (text[0] + text[2]) / c_, 0), dy = Math.max(text[1] / c_ - y, y - (text[1] + text[3]) / c_, 0); return .4 + .6 * clamp((Math.hypot(dx, dy) - 10) / 40, 0, 1) })()
      const cell = (along, y, c, a = 1) => {
        const x = X(along); if (what(x, y) !== 8) return
        const lune = moonlit && Math.hypot(x + .5 - stars[0], y + .5 - stars[1]) < 9.6, key = SLED_KEY[c], i = clamp(Math.round((250 - y) / 10), 0, 15) * 4, veil = Math.abs(x - puff[i]) < puff[i + 1] * .8 ? .5 : 1
        out.push([x - ox, y - oy, 1, ...(c === 'n' ? [.86, .22, .16] : ink3(key[0], lune ? key[2] : ramp.dark < .5 ? key[1] * .45 : key[1])), a * hush * veil * (lune ? Math.max(pale, .9) : pale)])
      }
      const level = (along, i) => Math.round(sledY(X(along)) + 1.7 * Math.sin(t * 1.3 - i * .9 + sled.seed))
      // four animals, none in step with another; the leader first
      const team = [0, 1, 2, 3].map(i => { const at_ = head - 15 - i * 16, p = Math.floor(t * (6.2 + [0, .5, -.3, .3][i]) + [0, 2.4, 4.9, 1.3][i]) % 6; return { at: at_, p, y: level(at_ + 7, i) - 7 - (p === 3 || p === 4 ? 1 : 0) } }), back = head - 88, y0 = level(back + 10, 4.6) - 9
      let from = [back + 19, y0 + 7]      // the reins, from the hand to every neck
      for (const a of team.slice().reverse()) { const to = [a.at + 9, a.y + 6], n = to[0] - from[0]; for (let q = 1; q < n; q++) cell(from[0] + q, Math.round(mixf(from[1], to[1], q / n) + (n > 9 ? 1.6 * Math.sin(Math.PI * q / n) : 0)), 'z'); from = to }
      for (const a of team) for (const [i, j, c] of DEER_[a.p]) cell(a.at + i, a.y + j, c)
      cell(team[0].at + 14, team[0].y + 5, 'n')
      for (const [i, j, c] of SLED_) cell(back + i, y0 + j, c)
      // a little rime off the runners: one cell, gone again at once
      for (let n = Math.floor(u / .55), i = n; i > n - 3 && i >= 0; i--) { const born = (i + chance(i + sled.seed) * .8) * .55, age = u - born, life_ = .35 + .5 * chance(i * 3 + sled.seed); if (age < 0 || age > life_ || chance(i * 5 + sled.seed) < .35) continue; const x = Math.floor(sledX(born)) - 88 - Math.floor(3 * chance(i * 9)); cell(x, Math.round(sledY(X(x)) + 6 + age * 5), 'w', age > life_ * .6 ? .45 : .9) }
    }
  })
  // Christmas morning: whoever slept through it finds two runners and many hooves on the roof, and a parcel at the door. It snows in over the day.
  const morning = { key: '', till: 0 }
  PLAY.morning = t => { morning.till = t + 60 }
  GUESTS.push({
    step(t) {
      const h = want.hour, is = want.month === 12 && want.date === 25 && h >= 5, left = t < morning.till ? 12 : !is ? 0 : Math.ceil(12 * clamp(1 - (h - 10) / 13.4, 0, 1)), key = left + (h > 13 ? 'w' : '')
      if (key === morning.key) return; morning.key = key
      const deep = (left / 12) ** .8, cells = []
      if (left) TRACKS.replace(/^\n/, '').split('\n').forEach((row, j) => [...row].forEach((c, i) => {
        const x = 594 + i, y = 248 + j; if (c === '.' || what(x, y) !== 0 || chance(i * 3.1 + j * 17.7) > deep * 1.35 + (c === 'd' ? .1 : 0)) return
        const n = at(x, y), to = TRACK_TONE[c], a = clean[0][n] / 17, b = clean[0][n + 1] / 17, side = c === 'l' || c === 'c' ? .4 : 0
        cells.push([x, y, Math.round(mixf(a, to + side, deep)), Math.round(mixf(b, to - side, deep)), clean[0][n + 2] / 28, 0, c === 'l' || c === 'c' ? .85 : .2])
      }))
      put('tracks', cells); put('parcel', is || t < morning.till ? cellsOf(PARCEL[h > 13 ? 1 : 0], PARCEL_KEY, 652, 293) : null)
    }
  })

  // The plume, sixteen heights ten cells apart: where the smoke that is there now has been carried since it left the chimney.
  const puff = new Float32Array(64), AGE = [0]; for (let i = 1; i < 16; i++) AGE.push(AGE[i - 1] + 10 / (6.2 + 9 * Math.exp(-i / 3.4)))
  const smoke = t => {
    for (let i = 0; i < 16; i++) {
      const born = t - AGE[i]; let x = 0
      for (let j = 1; j <= i; j++) { const mid = (AGE[j] + AGE[j - 1]) / 2; x += (AGE[j] - AGE[j - 1]) * Math.min(1, j / 5) * (1.1 + .9 * Math.sin((born + mid) * .13) + 13 * gust(born + mid - .6)) }
      x += Math.min(1, AGE[i] / 6) * (3.4 * Math.sin(born * .52) + 2.2 * Math.sin(born * .23 + 1))
      puff.set([640.5 + x, 2.1 + 12.5 * (AGE[i] / 17) ** .72 * (1 + .22 * Math.sin(born * .9) + .12 * Math.sin(born * 2.1)), AGE[i], .82 + .18 * live.work], i * 4)
    }
  }
  const blow = new Float32Array(10)

  // A falling star, rarely, and never the same one twice: every ten to twenty minutes if the sky is dark and open, now and then a second
  // close behind. It kindles, burns brightest late, goes out fast; behind it the trail cools cell by cell where it hangs.
  const meteor = { next: cfg.still ? 1e9 : now() + rand(180, 900), all: [] }
  const GLINT = [[.17, .25, .47, .55], [.30, .43, .68, .8], [.52, .68, .88, 1], [.80, .90, .98, 1], [1, .99, .93, 1]]
  const open_sky = () => ramp.dark > .8 && air.thick < .12 && live.cloud < .55 && build_ >= 3.2
  const kindle = (t, like) => {
    const from = ox + (live.left + .04) * cols, to = ox + (.96 - live.right) * cols, small = Math.random() < .6, long = small ? rand(26, 58) : rand(64, 128), dir = like ? like.dir : Math.random() < .5 ? -1 : 1, lean = like ? like.lean + rand(-.05, .05) : rand(.16, 1.05)
    const dx = Math.cos(lean) * dir, dy = Math.sin(lean), x = rand(Math.max(from, from - dx * long), Math.min(to, to - dx * long)), y = oy + rand(6, Math.max(16, Math.min(rows * .30, 190 - oy - dy * long)))
    return { t, x, y, dx, dy, dir, lean, long, pace: rand(95, 165), glow: small ? rand(.5, .72) : rand(.8, 1), cool: rand(.16, .30) }
  }
  const starfall = t => { const one = kindle(t); meteor.all.push(one); if (Math.random() < .22) meteor.all.push(kindle(t + rand(1.6, 5), one)) }
  PLAY.star = t => { if (ramp.dark > .5) starfall(t) }
  GUESTS.push({
    step(t) {
      if (t > meteor.next) { if (open_sky() && may(t, 7, 30)) { starfall(t); meteor.next = t + clamp(420 - 540 * Math.log(1 - Math.random()), 420, 2700) } else meteor.next = t + rand(20, 70) }
      if (meteor.all.length) meteor.all = meteor.all.filter(s => t < s.t + s.long / s.pace + 1.6)
    },
    dots(t, out) {
      for (const s of meteor.all) {
        const flat_ = Math.abs(s.dx) > s.dy, per = 1 / Math.max(Math.abs(s.dx), s.dy), head = (t - s.t) * s.pace; if (head < 0) continue
        for (let i = 0; i * per <= Math.min(head, s.long); i++) {
          const way = i * per, u = way / s.long, since = (head - way) / s.pace, burn_ = Math.min(1, u * 3.2) * (.62 + .5 * u) * smooth(1, .90, u) * s.glow, tone = Math.ceil(burn_ * 5 * Math.exp(-since / s.cool) - .45) - 1; if (tone < 0) continue
          const x = Math.floor(s.x) + (flat_ ? i * s.dir : Math.round(s.dx * way)), y = Math.floor(s.y) + (flat_ ? Math.round(s.dy * way) : i); if (x < 0 || x >= AW) continue
          if (y >= 0 && (y >= AH || Math.floor(clean[1][at(x, y)] % 100 / 10) !== 8)) continue      // it falls behind the trees and the hills
          if (Math.hypot(x - stars[0], y - stars[1]) < 11) continue
          const h = (227 - y) / 10, p = clamp(h | 0, 0, 15) * 4; if (h > 0 && h < 13 && Math.abs(x - puff[p]) < puff[p + 1] * 1.4) continue      // and behind the steam
          const c = GLINT[Math.min(4, tone)]; out.push([x - ox, y - oy, 1, c[0], c[1], c[2], c[3]])
        }
      }
    }
  })

  /* ── the painting. When the scene comes, somebody paints it: gouache on dark paper, in three goes. Broad flat strokes lay the
   * masses, middling ones follow the form, then the brush finds the drawing itself, and last come the lights, one dab at a time.
   * The finished picture is looked at once, and every stroke takes one tone out of it. A stroke is pulled across the easel cell
   * by cell, so later paint really lies on earlier paint. rgb = the paint, a = 0 paper, 128 paint, 255 the picture itself. ── */
  const HAND = 4.6, FIRST_LAMP = 2.75      // how the strokes are timed against each other, from the bare paper to the last dab; from here on (in build_) the lamps are lit
  // What it takes on the clock. One sees it whenever Hermes opens, so it is brisk: the big brush sweeps in, and the hand slows down where the small things are.
  const HURRY = 1.9, pull = s => 3.2 * (1 - (1 - s) ** 2.3)
  let easel = null, hand_ = 0, alight = cfg.still || cfg.again ? 99 : 0, shown_ = false      // hand_: how far, 0 to 1; alight: seconds since the picture stands
  const easelTex = tex(8, gl.NEAREST, gl.CLAMP_TO_EDGE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  const AIR = 0, HILL = 1, LAKE = 2, BACK = 3, WOOD_ = 4, LAND = 5, HUT = 6
  const sort_ = (x, y) => {      // what a painter would call this cell: one of seven masses
    if (y < 0) return AIR
    const i = at(x, y), m = art[1][i] % 100 / 10 | 0, plant = art[1][i + 2] > 0
    if (m === 8) return AIR; if (m === 7) return LAKE; if (m === 9) return plant ? BACK : HILL; if (plant && m !== 6) return WOOD_
    if (x > 594 && x < 742 && y > 226 && y < 297) return HUT
    const under = 344 + (600 - x) * .21
    return (x < 330 && y < 350) || y > (x > 600 ? 362 : under + 5) ? LAKE : LAND      // tongues of snow belong to the ice they lie on
  }
  // Thinking of all strokes takes a tenth of a second, so it is done in small steps while the first ones are already being pulled.
  const paintPlan = function* (e, pic, luna, sun, ox, oy, cols, rows) {      // the view as it was when the picture was looked at
    const { top, tall, strokes } = e, kind_ = new Uint8Array(AW * tall), shine = new Uint8Array(AW * tall), L = new Float32Array(cols * rows)
    for (let y = top; y < AH; y++) for (let x = 0; x < AW; x++) kind_[(y - top) * AW + x] = sort_(x, y)
    const what = (x, y) => x < 0 || x >= AW || y < top || y >= AH ? 255 : kind_[(y - top) * AW + x], seen = (x, y) => x >= ox && x < ox + cols && y >= oy && y < oy + rows
    const px = (x, y) => ((rows - 1 - (y - oy)) * cols + x - ox) * 4      // the picture was read bottom up
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) { const i = px(x + ox, y + oy); L[y * cols + x] = pic[i] * .3 + pic[i + 1] * .59 + pic[i + 2] * .11 }
    const li = (x, y) => L[(y - oy) * cols + x - ox]
    const disc = sun[2] > .01 && sun[3] > -1.2 ? [Math.round(sun[0]), Math.round(sun[1]), 7.5] : luna[3] > .05 ? [Math.floor(luna[0]), Math.floor(luna[1]), 10.5] : null      // x, y, its edge
    { // the lights: whatever stands out from its surroundings, and everything with a colour of its own
      const sum = new Float64Array((cols + 1) * (rows + 1)); for (let y = 0; y < rows; y++) { let row = 0; for (let x = 0; x < cols; x++) { row += L[y * cols + x]; sum[(y + 1) * (cols + 1) + x + 1] = sum[y * (cols + 1) + x + 1] + row } }
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const X = x + ox, Y = y + oy, g = what(X, Y); if (g === 255) continue
        const r = g === AIR ? 2 : 6, x0 = Math.max(0, x - r), x1 = Math.min(cols, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(rows, y + r + 1), w = cols + 1, mean = (sum[y1 * w + x1] - sum[y0 * w + x1] - sum[y1 * w + x0] + sum[y0 * w + x0]) / ((x1 - x0) * (y1 - y0)), m = Y < 0 ? 8 : art[1][at(X, Y)] % 100 / 10 | 0
        if (m === 4 || m === 5 || m === 6 || (m === 1 && g === HUT)) shine[(Y - top) * AW + X] = 3; else if (g === AIR ? ramp.dark > .4 && L[y * cols + x] > mean + 11 : g === HILL || g === BACK ? 0 : L[y * cols + x] > mean * 1.2 + 12) shine[(Y - top) * AW + X] = 1
      }
      if (disc) for (let y = -28; y <= 28; y++) for (let x = -28; x <= 28; x++) if (what(disc[0] + x | 0, disc[1] + y | 0) === AIR) { const r = Math.hypot(x, y); if (r < disc[2]) shine[((disc[1] + y | 0) - top) * AW + (disc[0] + x | 0)] = 2 }
    }
    yield
    const last = {}
    const allowed = e.allowed = (s, x, y) => { const g = what(x, y); if (g === 255 || !seen(x, y) || (s.only >= 0 && g !== s.only)) return false; if (s.mode !== 2) return true; const v = shine[(y - top) * AW + x]; return !v || (v === 2 ? s.round : s.light) }
    // one stroke: along which cells, how wide, how each hair of the brush begins and runs dry
    const stroke = (pts, W, o = {}) => {
      const way = []; let long = 0
      const [a, z] = [pts[0], pts[pts.length - 1]], flat_ = Math.abs(z[0] - a[0]) >= Math.abs(z[1] - a[1])      // lying strokes are made of rows, standing ones of columns
      const [A_, B_] = flat_ ? [0, 1] : [1, 0], from_ = Math.round(a[A_]), to_ = Math.round(z[A_]), dir = to_ < from_ ? -1 : 1
      for (let v = from_, n = 1; dir * (to_ - v) >= 0; v += dir) { while (n < pts.length - 1 && dir * (pts[n][A_] - v) < 0) n++; const p = pts[n - 1], q = pts[n], w = Math.round(mixf(p[B_], q[B_], clamp((v - p[A_]) / (q[A_] - p[A_] || 1), 0, 1))); flat_ ? way.push(v, w) : way.push(w, v) }      // every column once, or a hair of paper stays between them
      long = way.length / 2; W = Math.max(1, Math.round(W)); const fray = Math.min(long * .34, 2 + W * (o.fray ?? 1.3)), hair = []
      for (let j = 0, a = 0, b = 0; j < W; j++) { if (!j || Math.random() < .62) { a = Math.random() ** 1.6 * fray * .6; b = Math.random() ** 1.3 * fray } const rim = Math.abs(j - (W - 1) / 2) / (W / 2); hair.push(a + rim * rim * fray * .25, long - 1 - b - rim * rim * fray * .35, o.dry && Math.random() < o.dry ? long * rand(.5, .9) : 1e9, rand(.06, .22) * long, Math.round(b * .7 + rim * W * .22)) }
      const s = { way, long, W, hair, flat: flat_, taper: o.taper, only: o.only ?? -1, mode: o.mode || 0, tint: null, t0: 0, t1: 0, i: 0, bow: rand(.35, .8) }
      s.span = long; for (let j = 0; j < W; j++) { if (long < 4) hair[j * 5 + 4] = 0; s.span = Math.max(s.span, long + hair[j * 5 + 4]) }      // steps until the last hair is through
      if (o.mode !== 2) s.tint = tone(s, o.q ?? .5, o.from ?? s.only); return s
    }
    const each = e.each = (s, i, f) => {      // the cells of a stroke at one step of its way
      const u = i / Math.max(1, s.long - 1), w = s.W * (s.taper ? 1 - s.taper * u : s.W < 4 ? 1 : .66 + .34 * Math.sin(Math.PI * Math.min(1, u * 1.1 + .08) ** .8)), mid = (s.W - 1) / 2
      for (let j = 0; j < s.W; j++) {
        const h = j * 5, n = i - s.hair[h + 4]; if (n < 0 || n >= s.long || Math.abs(j - mid) > w / 2 || (s.long > 3 && (n < s.hair[h] || n > s.hair[h + 1])) || (n > s.hair[h + 2] && n < s.hair[h + 2] + s.hair[h + 3])) continue
        const d = Math.round(j - mid), x = s.way[n * 2], y = s.way[n * 2 + 1]; s.flat ? f(x, y + d) : f(x + d, y)
      }
    }
    const tone = (s, q, from) => {      // one tone out of the finished picture, one that is really there
      const got = [], by = Math.max(1, Math.floor(s.long / 26)); for (let i = 0; i < s.long; i += by) { const x = s.way[i * 2], y = s.way[i * 2 + 1]; for (let d = -s.W / 2; d <= s.W / 2; d += Math.max(1, s.W / 4)) { const X = Math.round(s.flat ? x : x + d), Y = Math.round(s.flat ? y + d : y); if (seen(X, Y) && (from < 0 || what(X, Y) === from) && shine[(Y - top) * AW + X] < 2) got.push(li(X, Y), px(X, Y)) } }
      if (got.length < 6) return last[from] || [...want.veil.map(v => v * 255)]
      const order = Array.from({ length: got.length / 2 }, (_, i) => i).sort((a, b) => got[a * 2] - got[b * 2]), i = got[order[Math.min(order.length - 1, order.length * q | 0)] * 2 + 1]
      return last[from] = [pic[i], pic[i + 1], pic[i + 2]]
    }
    // a hand takes its strokes one after the other, never at an even pace; how many hands is how many strokes are on their way at once
    const work = (list, from, to, hands = 1) => {
      list = list.filter(s => { for (let i = 0; i < s.long; i += 3) if (s.way[i * 2] > ox - 14 && s.way[i * 2] < ox + cols + 14 && s.way[i * 2 + 1] > oy - 14 && s.way[i * 2 + 1] < oy + rows + 14) return true; return s.long < 4 && seen(s.way[0], s.way[1]) })
      const need = list.map(s => (s.long + 7) ** .62 * rand(.7, 1.45))
      for (let h = 0; h < hands; h++) { const mine = []; for (let i = h; i < list.length; i += hands) mine.push(i); const all_ = mine.reduce((a, i) => a + need[i], 0), late = (to - from) * .14 * h / hands; let t = from + late; const pace = (to - from - late) / Math.max(all_, 1e-6)
        for (const i of mine) { const s = list[i], d = need[i] * pace; s.t0 = t; s.t1 = t + d * 1.12; t += d; strokes.push(s) } }
    }
    const X0 = ox - 12, X1 = ox + cols + 12, wide = X1 - X0
    // lanes across the open window, from the first height to the last, now from the left and now from the right
    const lanes = (y0, y1, W, long, o) => {
      const out = [], way = Math.sign(y1 - y0) || 1; let turn = Math.random() < .5
      for (let y = y0; way * (y1 - y) > -W * .3; y += way * W * rand(.62, .84)) {
        const cuts = [X0 - rand(0, 20)]; while (cuts[cuts.length - 1] < X1) cuts.push(cuts[cuts.length - 1] + long * rand(.65, 1.4))
        const row = []; for (let i = 1; i < cuts.length; i++) { const a = cuts[i - 1] - W * .9 - rand(0, 8), b = cuts[i] + W * .9 + rand(0, 8), arc = rand(-1, 1.6) * Math.min(W * .26, (b - a) * .022), tilt_ = rand(-1, 1) * Math.min(W * .22, (b - a) * .02), yy = y + rand(-.16, .16) * W, p = Array.from({ length: 13 }, (_, i) => { const v = i / 12; return [mixf(a, b, v), yy + tilt_ * (v - .5) - arc * 4 * v * (1 - v) + arc * .5] }); row.push(stroke(turn ? p.reverse() : p, W * rand(.85, 1.15), o)) }
        if (turn) row.reverse(); out.push(...row); turn = !turn
      }
      return out
    }
    const crest = (g, x) => { for (let y = top; y < AH; y++) if (what(x, y) === g) return y; return 1e3 }
    // the trees: where a top stands above its neighbours there is one, and its boughs reach as far as the drawing lets them
    const firs = g => { const tops = Array.from({ length: AW }, (_, x) => crest(g, x)), out = []; for (let x = 0; x < AW; x++) { let is = tops[x] < 290; for (let d = -8; d <= 8 && is; d++) { const v = tops[x + d] ?? 1e3; if (v < tops[x] || (v === tops[x] && d < 0)) is = false } if (is) { let foot = tops[x]; for (let y = foot, gap = 0; y < AH && gap < 14; y++) if (what(x, y) === g) { foot = y; gap = 0 } else gap++; if (foot - tops[x] > 14) out.push({ x, top: tops[x], foot, far: Math.min(34, 5 + (foot - tops[x]) * .19) }) } } return out }
    const reach = (f, g, side, y) => { let n = 2; const most = Math.min(f.far, 4 + (y - f.top) * .30); while (n < most && what(f.x + side * (n + 1), y) === g) n++; return Math.min(most, n + 2) }
    const boughs = (f, g, step, W, o) => { const out = []; let side = Math.random() < .5 ? 1 : -1; for (let y = f.foot - 1; y > f.top - 2; y -= step * rand(.8, 1.2) / 2) { const n = reach(f, g, side, Math.round(y)), fall = n * rand(.28, .48), w = Math.max(2, Math.min(W, 2 + (y - f.top) * .1)); out.push(stroke([[f.x - side * 2, y - fall * .7], [f.x + side * n * .55, y - fall * .25], [f.x + side * n, y + fall * .35]], w * rand(.85, 1.2), { ...o, only: g })); side = -side } return out }
    const spread = (trees, make, from, to, hands) => { const n = trees.length; trees.forEach((f, i) => { const a = from + (to - from) * .42 * i / Math.max(1, n - 1); work(make(f), a, a + (to - from) * .58, hands) }) }
    const here = list => list.filter(f => f.x + f.far > ox && f.x - f.far < ox + cols), near = here(firs(WOOD_)), back = here(firs(BACK)), mix_ = list => list.map(f => [Math.random() * 90 + f.x, f]).sort((a, b) => a[0] - b[0]).map(e => e[1])
    const jetty = (v, a, b) => { const y = x => mixf(332 + (600 - x) * .125, 339 + (600 - x) * .215, v); return Array.from({ length: 6 }, (_, i) => { const x = mixf(a, b, i / 5); return [x, y(x) + Math.sin(i * 1.7 + v * 5) * .8] }) }      // from the bank out to where we stand
    const ridge = (g, a, b, low) => { const p = []; for (let i = 0; i <= 14; i++) { const x = mixf(a, b, i / 14); let y = 0, n = 0; for (let d = -6; d <= 6; d += 3) { const c = crest(g, Math.round(clamp(x + d, 0, AW - 1))); if (c < 900) { y += c; n++ } } p.push([x, (n ? y / n : p.length ? p[p.length - 1][1] - low : 285) + low]) } return p }
    const high_ = 300 - oy

    // first the masses
    work(lanes(292, oy - 2, Math.max(24, high_ / 9), wide * .62, { from: AIR, dry: .14 }), 0, 1.1, 2)
    work([stroke(ridge(HILL, Math.min(470, X1), X0, 9), 20, { from: HILL, q: .4, dry: .1 }), stroke([[X0, 298], [Math.min(470, X1), 300]], 17, { from: HILL, q: .5, dry: .1 })], .62, 1.05)
    work(lanes(314, oy + rows, 19, wide * .6, { from: LAKE, q: .45, dry: .14 }), .80, 1.4, 2)
    work(back.map(f => stroke([[f.x, f.foot + 2], [f.x, f.top + 5]], f.far * 1.5, { from: BACK, taper: .86, fray: .7 })), 1.0, 1.35, 2)
    work(near.flatMap(f => { const two = [-1, 1].map(d => stroke([[f.x + d * f.far * .38, f.foot + rand(0, 4)], [f.x + d * f.far * .2, (f.foot + f.top) / 2], [f.x + d, f.top + rand(3, 9)]], f.far * 1.02, { from: WOOD_, q: .16, taper: .8, fray: .8, dry: .08 })); two[1].tint = two[0].tint; return two }), 1.08, 1.75, 3)
    work([[455, 960, 299, 13], [404, 470, 318, 9], [470, 960, 309, 15], [960, 520, 322, 15], [560, 960, 336, 15], [960, 640, 348, 9]].map(([a, b, y, w]) => stroke([[a, y + 2], [(a + b) / 2, y - 2], [b, y + 1]], w, { from: LAND, q: .34, dry: .1 })), 1.25, 1.68, 2)
    work([stroke(jetty(.30, 690, X0), 21, { from: LAND, q: .62, dry: .06 })], 1.62, 2.04); work([stroke(jetty(.98, 628, X0), 9, { from: LAND, q: .06, dry: .1 })], 1.80, 2.14)      // first the snow that comes off the bank, then the dark under its edge
    work([stroke([[606, 257], [660, 252], [722, 250]], 22, { from: HUT, q: .62 }), stroke([[606, 282], [736, 281]], 22, { from: HUT, q: .2 })], 1.62, 1.95)

    yield

    // then the form
    work(lanes(294, oy - 2, 11, 150, { only: AIR }), .95, 2.05, 3)
    { // curtains are pulled up from their hem, clouds are dabbed
      const moon_ = disc || [-999, -999], hems = [], puffs = []; for (let x = ox + 2; x < ox + cols; x += rand(3, 6)) for (let y = Math.min(280, oy + rows - 1) | 0, X = x | 0; y > oy + 8; y--) { const i = px(X, y); if (what(X, y) === AIR && ramp.dark > .4 && Math.hypot(X - moon_[0], y - moon_[1]) > 60 && pic[i + 1] > pic[i + 2] * .86 && pic[i + 1] > 34) { hems.push(stroke([[X, y + 1], [X + rand(-1, 1), y - rand(16, 44)]], rand(3, 6), { only: AIR, taper: .6, q: .7 })); y -= 46 } }
      for (let y = oy + 6; y < 285; y += 6) { let mean = 0, n = 0; for (let x = ox; x < ox + cols; x += 5) if (what(x, y) === AIR && seen(x, y)) { mean += li(x, y); n++ } mean /= Math.max(1, n); for (let x = ox + rand(0, 9); x < ox + cols; x += rand(9, 16)) { const X = x | 0; if (seen(X, y) && what(X, y) === AIR && Math.hypot(X - moon_[0], y - moon_[1]) > 30 && !shine[(y - top) * AW + X] && li(X, y) > mean + 7 && li(X, y) > li(X, clamp(y + 9, oy, oy + rows - 1)) + 3) puffs.push(stroke([[x - rand(6, 12), y + 2], [x, y - 1], [x + rand(6, 14), y + 1]], rand(4, 7), { only: AIR, q: .6 })) } }
      work(hems, 1.55, 2.35, 2); work(puffs, 1.5, 2.2, 2)
    }
    yield
    const slopes = o => { const out = []; for (let x = Math.min(468, X1); x > X0; x -= rand(9, 15)) { const y = crest(HILL, clamp(Math.round(x), 0, AW - 1)); if (y > 330) continue; const d = (crest(HILL, clamp(Math.round(x + 9), 0, AW - 1)) - crest(HILL, clamp(Math.round(x - 9), 0, AW - 1))) >= 0 ? 1 : -1, n = rand(24, 40); out.push(stroke([[x - d * 5, y - 1], [x + d * n * .5, y + n * .22], [x + d * n, y + n * .40]], rand(6, 9), { ...o, only: HILL })) } return out }
    work(slopes({}), 1.35, 1.9, 2); work(lanes(290, 309, 7, 90, { only: HILL }), 1.6, 2.05, 2)
    work(lanes(309, oy + rows, 8, 110, { only: LAKE }), 1.6, 2.35, 3)
    work(back.flatMap(f => boughs(f, BACK, 13, 6, {})), 1.6, 2.2, 2)
    spread(mix_(near), f => boughs(f, WOOD_, 8, 6, { q: rand(.42, .60) }), 1.75, 3.0, 1)
    yield
    const drifts = (W, long, o) => lanes(300, 362, W, long, { ...o, only: LAND }).filter(s => Math.max(s.way[0], s.way[s.way.length - 2]) > 395), planks = (n, o) => { const out = []; for (let i = 0; i < n; i++) { const v = (i + .5) / n * 1.16 - .1; let x = 662 + rand(-24, 24); while (x > X0) { const l = rand(110, 210); out.push(stroke(jetty(v, x, x - l), o.w * rand(.85, 1.15), { ...o, only: LAND })); x -= l * .86 } } return out.sort((a, b) => b.way[0] - a.way[0] + rand(-60, 60)) }
    work(drifts(6, 80, {}), 1.95, 2.8, 2); work(planks(9, { w: 7 }), 2.15, 3.0, 2)
    const house = (o, by) => { const out = []; for (let x = 646; x < 744; x += by) out.push(stroke([[x, 235], [x - 20, 252], [x - 46, 270]], by * 1.5, { ...o, only: HUT })); for (let y = 266; y < 299; y += by * .8) out.push(stroke([[600, y], [745, y]], by * 1.3, { ...o, only: HUT })); return out }
    work(house({ q: .36 }, 8), 1.95, 2.4)

    if (disc) { // the glow round the moon, laid in lying dabs from the outside in: a pale place where it will stand
      const glow_ = r => { const got = []; for (let a = .2; a < 6.2; a += .4) { const x = Math.round(disc[0] + Math.cos(a) * r), y = Math.round(disc[1] + Math.sin(a) * r); if (seen(x, y) && what(x, y) === AIR) got.push([li(x, y), px(x, y)]) } if (!got.length) return null; const i = got.sort((a, b) => a[0] - b[0])[got.length >> 1][1]; return [pic[i], pic[i + 1], pic[i + 2]] }
      const list = []; for (const [R, r, W] of [[36, 30, 9], [25, 21, 7], [17, disc[2] + 1.5, 7]]) { const ink = glow_(r); if (ink) for (let y = -R * .72, turn = 1; y <= R * .72; y += W * .7, turn = -turn) { const n = Math.sqrt(R * R - y * y) * rand(.85, 1.3), off = rand(-.2, .2) * R, s = stroke([[disc[0] + off - n * turn, disc[1] + y + rand(-1, 1)], [disc[0] + off, disc[1] + y - 1], [disc[0] + off + n * turn, disc[1] + y + rand(-1, 1)]], W * rand(.8, 1.2), { only: AIR, fray: 1.8 }); s.tint = ink; list.push(s) } }
      work(list, 1.75, 2.6, 2)
    }
    yield

    // then the drawing itself, with the lights still left out
    const true_ = { mode: 2, fray: 1.1 }
    work(lanes(296, oy - 2, 15, 170, { ...true_, only: AIR }), 1.95, 3.15, 3)
    work(slopes(true_).concat(lanes(280, 311, 8, 130, { ...true_, only: HILL })), 2.0, 2.7, 2)
    work(lanes(308, oy + rows, 10, 130, { ...true_, only: LAKE }), 2.25, 3.25, 2)
    yield
    work(back.flatMap(f => boughs(f, BACK, 9, 7, true_)), 2.3, 2.9, 2)
    spread(mix_(near), f => boughs(f, WOOD_, 7, 7, true_), 2.65, 3.8, 1)
    yield
    work(drifts(8, 110, true_), 2.75, 3.55, 2); work(planks(9, { ...true_, w: 9 }), 2.85, 3.7, 2); work(house(true_, 8), 2.4, 3.05)

    yield

    // what no brush has reached, and the lights: every dab begins at a cell that is still missing
    const done = new Uint8Array(AW * tall), cover = s => { for (let i = 0; i < s.span; i++) each(s, i, (x, y) => { if (allowed(s, x, y)) done[(y - top) * AW + x] = 1 }) }
    { let n = 0; for (const s of [...strokes]) if (s.mode === 2) { cover(s); if (++n % 160 === 0) yield } }
    const dabs = Array.from({ length: 7 }, () => []), rest = [], stars_ = []
    const yy = Array.from({ length: rows }, (_, i) => i + oy).sort(() => Math.random() - .5)
    let row_ = 0; for (const y of yy) { if (++row_ % 40 === 0) yield; for (let x = ox; x < ox + cols; x++) {
      const g = what(x, y), i = (y - top) * AW + x; if (g === 255 || done[i] || shine[i] === 2) continue
      const lit_ = shine[i], n = rand(12, 28), side = near.reduce((a, f) => Math.abs(f.x - x) < Math.abs(a - x) ? f.x : a, -999) > x ? -1 : 1
      if (g === AIR && lit_) { const s = stroke([[x, y], [x + 1, y]], 2, { mode: 2, only: AIR }); s.light = true; s.seed = [x, y]; cover(s); stars_.push(s); done[i] = 1; continue }
      const lean = g === WOOD_ || g === BACK ? side * .42 : g === LAND && x < 600 ? -.17 : rand(-.06, .06), a = x - (g === WOOD_ ? 2 * side : 3), d = g === WOOD_ || g === BACK ? side : 1
      const s = stroke([[a, y - Math.abs(lean) * 1], [a + d * n, y + lean * d * n * .9]], rand(4, 7), { mode: 2, only: g, fray: .5 }); s.light = true; cover(s); done[i] = 1; s.seed = [x, y]; (lit_ ? dabs[g] : rest).push(s)
    } }
    const along = (l, f) => l.map(s => [f(s) + rand(-26, 26), s]).sort((a, b) => a[0] - b[0]).map(e => e[1])
    work(along(rest, s => s.seed[0]), 3.1, 4.0, 3); work(along(dabs[LAKE], s => -s.seed[0]), 3.2, 3.9); work(along(dabs[WOOD_], s => s.seed[0] * .8 - s.seed[1]), 3.45, 4.25, 4)
    work(along(dabs[LAND], s => -s.seed[0]), 3.5, 4.3, 3); work(along(dabs[HUT], s => s.seed[1]), 3.2, 4.1); work(stars_.sort(() => Math.random() - .5), 3.0, 4.35, 2)
    if (disc) { // and last of all the moon, or the sun, in one turn of the brush
      const s = stroke([[0, 0], [1, 0]], 1, { mode: 2, only: AIR }), W = Math.ceil(disc[2] + 1) * 2; Object.assign(s, { W, at: disc, turn: rand(0, 6.28), light: true, round: true, long: 72, span: 80, lag: Array.from({ length: W }, () => rand(0, 8)), way: Array.from({ length: 144 }, (_, i) => Math.round(disc[i % 2])) })
      work([s], 4.05, 4.42)
    }
  }
  const lay = (e, s, i, wet) => {      // one step of a stroke onto the easel; at the tip the paint still stands a little brighter
    const b = e.px, put = (x, y) => {
      const j = ((y - e.top) * AW + x) * 4; if (b[j + 3] === 255 || !e.allowed(s, x, y)) return      // what is finished stays finished
      if (s.mode === 2 && !wet) b[j + 3] = 255
      else if (s.mode !== 2) { for (let c = 0; c < 3; c++) { const v = s.tint[c]; b[j + c] = v + wet * Math.min(5 + v * .07, (255 - v) * .14) }; b[j + 3] = 128 }
      if (x < e.x0) e.x0 = x; if (x > e.x1) e.x1 = x; if (y < e.y0) e.y0 = y; if (y > e.y1) e.y1 = y
    }
    if (s.round) for (let h = 0; h < s.W; h++) { const r = h / 2; if (i === Math.floor(h / s.W * s.long * .9 + s.lag[h] * .2)) for (let a = 0; a < 6.3; a += .4 / Math.max(.6, r)) put(Math.round(s.at[0] + Math.cos(a) * r), Math.round(s.at[1] + Math.sin(a) * r)) }      // round from the first touch, growing from its middle: half a turn would be a wrong phase
    else e.each(s, i, put)
    if (s.seed && !i) put(s.seed[0], s.seed[1])      // the cell this dab was made for
  }
  const paintOn = u => {      // before the scene is drawn: look, plan, and pull every stroke as far as the hand has come
    if (easel && easel.view !== [ox, oy, cols, rows].join()) { easel = null; if (hand_ < .12) hand_ = build_ = 0 }      // the window is still finding its place: a new sheet, and the brush catches up
    if (!easel) {
      const pic = new Uint8Array(cols * rows * 4), top = Math.min(0, oy) - 8, tall = AH - top; gl.uniform1f(u.uBuild, 2); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.readPixels(0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, pic)
      easel = { top, tall, view: [ox, oy, cols, rows].join(), px: new Uint8Array(AW * tall * 4), strokes: [], next: 0, busy: [] }
      for (let y = top, i = 3; y < AH; y++) for (let x = 0; x < AW; x++, i += 4) if (x < ox || x >= ox + cols || y < oy || y >= oy + rows) easel.px[i] = 255      // what nobody sees needs no painting
      easel.plan = paintPlan(easel, pic, gl.getUniform(scene.p, u.uLuna), gl.getUniform(scene.p, u.uSun), ox, oy, cols, rows)
      gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, easelTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, AW, easel.tall, 0, gl.RGBA, gl.UNSIGNED_BYTE, easel.px)
    }
    const e = easel, t = build_ / 3.2 * HAND; e.x0 = e.y0 = 1e9; e.x1 = e.y1 = -1e9
    if (e.plan) { const n = e.strokes.length, t0 = performance.now(); do if (e.plan.next().done) e.plan = null; while (e.plan && performance.now() - t0 < 12); if (e.strokes.length > n) e.strokes.push(...e.strokes.splice(e.next).sort((a, b) => a.t0 - b.t0)) }
    while (e.next < e.strokes.length && e.strokes[e.next].t0 <= t) e.busy.push(e.strokes[e.next++])
    e.busy = e.busy.filter(s => {
      const v = clamp((t - s.t0) / Math.max(.02, s.t1 - s.t0), 0, 1), to = Math.ceil(s.span * mixf(v, v * v * (3 - 2 * v), s.bow)), tip = s.mode === 2 || s.long < 8 || v >= 1 ? 0 : Math.min(9, s.long * .12 | 0)
      for (let i = s.i; i < to - tip; i++) lay(e, s, i, 0); s.i = Math.max(s.i, to - tip)
      if (tip) for (let i = s.i; i < to; i++) lay(e, s, i, i > to - 1 - tip / 2 ? 2 : 1); return v < 1
    })
    if (e.x1 >= e.x0) { gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, easelTex); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, AW); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, e.x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, e.y0 - e.top); gl.texSubImage2D(gl.TEXTURE_2D, 0, e.x0, e.y0 - e.top, e.x1 - e.x0 + 1, e.y1 - e.y0 + 1, gl.RGBA, gl.UNSIGNED_BYTE, e.px); for (const p of [gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS]) gl.pixelStorei(p, 0) }
    gl.uniform1f(u.uBuild, .5); gl.uniform1i(u.uEaselTop, e.top)
  }
  const putAway = () => { easel = null; gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D, easelTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null) }

  let pen = new Float32Array(2048)
  const points = list => { if (pen.length < list.length * 8) pen = new Float32Array(list.length * 12); let j = 0; for (const d of list) { pen[j] = d[0]; pen[j + 1] = d[1]; pen[j + 2] = d[2]; pen[j + 3] = 0; pen[j + 4] = d[3]; pen[j + 5] = d[4]; pen[j + 6] = d[5]; pen[j + 7] = d[6]; j += 8 } gl.useProgram(dots.p); gl.uniform2f(dots.u.uGrid, cols, rows); gl.bindVertexArray(cloud); gl.bindBuffer(gl.ARRAY_BUFFER, ink); gl.bufferData(gl.ARRAY_BUFFER, pen.subarray(0, j), gl.DYNAMIC_DRAW); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.POINTS, 0, list.length); gl.disable(gl.BLEND) }
  const draw = force => {
    const t = now(); gl.disable(gl.BLEND); send()
    if (force || t - lastScene > 1 / cfg.sceneFps - .01) {
      lastScene = t; const alt = live.alt ?? want.alt; ramp = RAMPS(alt, live.eve ?? want.eve)
      if (rampKey !== ramp) { rampKey = ramp; gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, lutTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 135, 10, gl.RGBA, gl.UNSIGNED_BYTE, ramp.lut) }
      const a = (live.left ?? want.left) + .05, z = .97 - live.right, place = v => ox + cols * (a + (z - a) * v); stars = [place(want.moon[0]), oy + rows * (want.moon[1] * .9 - .02)]
      swing(t); smoke(t); light()
      for (let i = 0; i < 10; i++) blow[i] = gust(t - i * .32)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fW); gl.viewport(0, 0, 555, 311); gl.useProgram(breeze.p); gl.uniform1i(breeze.u.uB, 4); gl.uniform1i(breeze.u.uNoise, 1); gl.uniform1f(breeze.u.uTime, t % 10000); gl.uniform1fv(breeze.u.uBlow, blow); gl.uniform1i(breeze.u.uReach, Math.max(...blow) > .02 ? 4 : 1); gl.bindVertexArray(flat); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, fA); gl.viewport(0, 0, cols, rows); gl.useProgram(scene.p); const u = scene.u
      gl.uniform1i(u.uA, 0); gl.uniform1i(u.uB, 4); gl.uniform1i(u.uLut, 5); gl.uniform1i(u.uNoise, 1); gl.uniform2i(u.uGrid, cols, rows); gl.uniform2i(u.uOrg, ox, oy)
      const num = { uTime: t % 10000, uSky: live.sky, uLoad: Math.max(live.load, tale.lift), uWork: live.work, uLamp: live.lamp, uFire: live.fire, uDark: ramp.dark, uDay: ramp.day, uSide: live.side ?? want.side, uShine: live.shine, uGloom: live.gloom, uCloud: live.cloud, uTrain: life.train.x, uPass: life.pass.x, uPace: life.pass.dir || 1, uMist: live.mist, uPale: want.pale, uVillage: want.village || 0, uGust: gust(t), uThick: air.thick * Math.min(1, live.fall * 1.6), uBuild: build_ >= 3.2 ? 2 : 1 - (1 - build_ / 3.2) ** 1.25 }
      for (const n in num) if (u[n]) gl.uniform1f(u[n], num[n])
      gl.uniform1f(u.uHomes, homes())
      gl.uniform1f(u.uWho, life.pass.who || 0); gl.uniform1f(u.uStill, life.pass.still || 0)
      const at_ = want.words ?? last_words, c_ = k / dpr; if (at_) gl.uniform4f(u.uWords, (at_[0] + at_[2] / 2) / c_, (at_[1] + at_[3] / 2) / c_, at_[2] / 2 / c_ * 1.42 + 12, at_[3] / 2 / c_ * 1.9 + 9)
      BANKS.forEach(([w, , , x, y, need, pace], i) => { const span = AW + w + 60, day_ = (want.hour || 0) * .2618, v = clamp((live.cloud - need - .27 * Math.sin(day_ * 2 + i * 2.4)) / .26 + .5, 0, 1); banks.set([Math.floor((((x + 230 * Math.sin(day_ + i * 1.9) + 130 * Math.sin(day_ * 3 + i * 2.7) + (live.sky - 500) * pace + w + 30) % span) + span) % span) - w - 30, Math.round(300 - (300 - y) * (300 - Math.min(0, oy)) / 300), v * v * (3 - 2 * v), 1], i * 4) })
      gl.uniform1i(u.uSheet, 6); gl.uniform1f(u.uTop, Math.min(0, oy)); gl.uniform4fv(u.uBank, banks); gl.uniform4fv(u.uSlot, slots); gl.uniform3fv(u.uAir, ramp.sky.flat()); gl.uniform3fv(u.uAura, ramp.glow); gl.uniform4fv(u.uPuff, puff); gl.uniform1i(u.uWind, 7); gl.uniform3fv(u.uGround, want.veil)
      { const l = lateOf(want.hour ?? 20), out = a => 1 - clamp((l - a) / .08, 0, 1); gl.uniform4f(u.uRooms, out(.34), out(.60), Math.max(out(.90), live.work), out(.08)) }      // the house goes to bed, one light after another
    gl.uniform4f(u.uLuna, stars[0], stars[1], want.moon[2], want.moon[3] * Math.max(0, 1 - 1.25 * air.thick) * (.30 + .70 * ramp.dark)); {      // the sun keeps out of the greeting: it stands above the words, and stays there once they are gone
        const sx = place(want.sun[0]), w_ = want.words ?? last_words; let sy = 299 - Math.max(-4, alt) * 10.5
        if (w_) { const l_ = ox + w_[0] / c_ - 11, r_ = ox + (w_[0] + w_[2]) / c_ + 11, t_ = oy + w_[1] / c_ - 11, b_ = oy + (w_[1] + w_[3]) / c_ + 9; if (sx > l_ && sx < r_ && sy > t_ && sy < b_) sy = t_ }
        gl.uniform4f(u.uSun, sx, sy, want.sun[2], alt) }
      let on_ = 0; for (let i = 0; i < 25; i++) if (bulb[i * 4 + 2] >= .02) on_ = i + 1
      gl.uniform1i(u.uLit, on_); gl.uniform4fv(u.uBulb, bulb); gl.uniform4fv(u.uGlow, glow)
      { const dx = life.fox.at - HEARTH[0]; gl.uniform4fv(u.uShade, [-36, -5, 3.5, 1, dx, life.fox.y - 308 - 4, 4.5, want.fox && life.fox.todo ? clamp((Math.abs(dx) - 10) / 8, 0, 1) : 0]) }      // the log and the fox stand in the light of the fire
      gl.bindVertexArray(flat); gl.uniform1i(u.uEasel, 8)
      if (build_ < 3.2) paintOn(u); else if (easel) putAway()
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      if (live.lamp > .02 || cfg.still) points(cordDots.map(d => [d[0] - ox, d[1] - oy, ...d.slice(2, 6), d[6] * Math.min(1, live.lamp * 2)]))
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fA); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fB); gl.blitFramebuffer(0, 0, cols, rows, 0, 0, cols, rows, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fB); gl.viewport(0, 0, cols, rows); const list = []; burn(t); flames(list); crumbs(list); fest(t, list); wings(t, list); if (build_ >= 3.2) for (const guest of GUESTS) guest.dots?.(t, list); snow(t, list); if (list.length) points(list)
    // The veil is worked out once for each cell, and only the finished picture is made large: on a big screen that is a small part of the work.
    gl.bindFramebuffer(gl.FRAMEBUFFER, fC); gl.viewport(0, 0, cols, rows); gl.useProgram(last_.p); gl.uniform1i(last_.u.uTex, 3); gl.uniform1f(last_.u.uCell, 1); gl.uniform1f(last_.u.uHigh, rows); gl.uniform1f(last_.u.uDim, Math.max(0, live.dim)); gl.uniform1f(last_.u.uEmber, Math.max(0, live.ember)); gl.uniform1f(last_.u.uPale, want.pale); gl.uniform1f(last_.u.uBar, 56 * dpr / k); gl.uniform3fv(last_.u.uVeil, want.veil); gl.uniform2i(last_.u.uGrid, cols, rows)
    gl.bindVertexArray(flat); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fC); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null); gl.blitFramebuffer(0, 0, cols, rows, 0, canvas.height - rows * k, cols * k, canvas.height, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, canvas.height - rows * k, cols * k, rows * k); fallen(t)      // snow falls in front of the veil and knows for itself where words stand
    if (!shown_) { shown_ = true; tell({ stands: true }) }
  }

  // The hut belongs into the open part of the window: in its middle when there is little room, else to the right, with the lake before it.
  const aim = () => { const open = (1 - want.left - want.right) * cols, f = .5 + .24 * clamp((open - 260) / 150, 0, 1); return Math.round(clamp(ANCHOR - want.left * cols - f * open, 0, Math.max(0, AW - cols))) }
  // One view for the greeting and the conversation alike, so nothing moves when a message is sent.
  const tilt = () => Math.min(Math.round(LAMPS - want.floor * rows), AH - rows)
  const frame = () => {                                    // which part of the drawing this window sees
    const D = [canvas.width, canvas.height]; k = Math.max(2, Math.ceil(D[0] / AW), Math.round(Math.min(D[0] / 620, D[1] / 330))); cols = Math.ceil(D[0] / k); rows = Math.ceil(D[1] / k)
    ox = aim(); live.ox = ox; live.left = want.left; live.right = want.right; oy = live.oy = tilt()
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, still); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, moving); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, done_); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    for (const [f_, t_] of [[fA, still], [fB, moving], [fC, done_]]) { gl.bindFramebuffer(gl.FRAMEBUFFER, f_); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t_, 0) } gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    lastScene = -1; live.left ??= want.left; tell({ prints: PRINTS.length - begin(), cell: k / dpr, grid: [cols, rows, ox, oy, k], roof: (ROOF - oy) * k / dpr })
  }
  const cost = { frames: 0, ms: 0 }
  // Between two pictures it naps instead of asking at every turn of the screen. If they keep coming late, the machine has other work: then half as many are enough for a while.
  let nap = 0, late = 1, easy = 0
  const halt = () => { pause.at ??= raw(); clearTimeout(nap); cancelAnimationFrame(timer); timer = 0 }, rate = n => build_ < 3.2 ? 60 : cfg.fps * want.pace * (n < easy ? .5 : 1)
  const settle_ = () => { if (live.ox !== null && (aim() !== ox || tilt() !== oy)) frame(); live.dim = live.half = live.ember = want.dim; live.mist = want.words ? 1 : 0; live.work = want.work; live.load = want.load; live.fire = want.fire; live.alt = want.alt; live.eve = want.eve; live.side = want.side; live.left = want.left; live.right = want.right;  live.shine = want.shine; live.gloom = want.gloom; live.cloud = want.cloud; live.lamp = 1; if (want.air) Object.assign(air, want.air); build_ = 9; for (let i = 0; i < 25; i++) lit[i] = i < want.lit ? 1 : 0; live_(now(), 0) }
  const tick = () => {
    goOn(); const n = performance.now(), each = 1000 / rate(n); if (n - last < each - 3) { timer = requestAnimationFrame(tick); return }
    if (build_ >= 3.2 && n > easy) { late += (Math.min(6, (n - last) / each) - late) * .02; if (late > 1.6) { late = 1; easy = n + 9e4; tell({ easy: true }) } }
    timer = -1; nap = setTimeout(() => { timer = requestAnimationFrame(tick) }, Math.max(0, each - 12))
    const dt = Math.min(.1, (n - last) / 1000), ease = s => 1 - Math.exp(-dt / s), t = now(); last = n
    if (live.dim < 0) live.dim = live.half = live.ember = want.dim; if (live.alt === null) { live.alt = want.alt; live.eve = want.eve; live.side = want.side; live.shine = want.shine; live.gloom = want.gloom; live.cloud = want.cloud }
    { const down = want.dim < live.dim      // the light is turned down softly: first the cold light of sky and snow, windows and fire glow on for a moment; on the way back they are the first
      live.half += (want.dim - live.half) * ease(down ? .2 : .38); live.dim += (live.half - live.dim) * ease(down ? .26 : .55); live.ember += (live.half - live.ember) * ease(down ? .85 : .2) }
    live.fall += (want.fall - live.fall) * ease(want.fall > live.fall ? .9 : 1.8); live.work += (want.work - live.work) * ease(1.6)
    live.load += (want.load - live.load) * ease(5); live.sky += dt * (.62 + .95 * live.load); live.fire += (want.fire - live.fire) * ease(want.fire > live.fire ? 2.6 : 5); live.kick *= Math.exp(-dt / 2.2); live.alt += (want.alt - live.alt) * ease(.8); live.eve = (live.eve ?? want.eve) + (want.eve - (live.eve ?? want.eve)) * ease(.8)
    if (Math.abs(live.ox - aim()) > .4) { live.ox += (aim() - live.ox) * ease(.16); const to = Math.round(live.ox); if (to !== ox) { ox = to; lastScene = -1 } }      // a panel opens: the view slides along with it
    if (Math.abs(live.oy - tilt()) > .4) { live.oy += clamp((tilt() - live.oy) * ease(.55), -.9, .9); const to = Math.round(live.oy); if (to !== oy) { oy = to; lastScene = -1 } }
    if (want.words) last_words = want.words; live.mist += ((want.words ? 1 : 0) - live.mist) * ease(.5)
    live.left += (want.left - live.left) * ease(.16); live.right += (want.right - live.right) * ease(.16)
    if (want.air) for (const n_ in air) air[n_] += ((want.air[n_] ?? air[n_]) - air[n_]) * ease(want.hurry ? 2.5 : 24)      // weather comes and goes slowly
      crown = clamp(crown + dt * (Math.max(0, air.thick - .1) * live.fall / 800 - 1 / 14400), 0, 1); if (t - crownTold > 60 || t < crownTold) { crownTold = t; tell({ crown: Math.round(crown * 1e3) / 1e3 }) }
    { const g = gust(t); aloft.fell += dt * air.speed * (1 + .35 * g); aloft.blown += dt * (2.6 * Math.sin(t * .11) + 1.8 * Math.sin(t * .037 + 1.3) + 11 * Math.max(0, air.wind - 1) + 17 * g * Math.min(1.5, air.wind)) }
    for (const n_ of ['side', 'shine', 'gloom', 'cloud']) live[n_] += (want[n_] - live[n_]) * ease(1.2)
    if (build_ < 3.2) { hand_ = Math.min(1, hand_ + Math.min(dt, .05) / HURRY); build_ = hand_ < 1 ? pull(hand_) : 3.2 } else alight += dt
    if (build_ > FIRST_LAMP) live.lamp += (1 - live.lamp) * ease(.45)
    for (let i = 0; i < 25; i++) { const on_ = i < want.lit && live.lamp > .5 && alight > i * .07 ? 1 : 0; lit[i] += (on_ - lit[i]) * ease(on_ ? .5 : 1.6) }
    if (laid === first) laid = first = begin()
    wait -= dt
    if (anew && wait < 0) { if (first < laid) { wait = .12; tread(first, false); first++ } if (first >= laid) { first = laid = begin(); anew = false } }      // the way is full: fresh snow over it, and a new walk
    else if (want.steps < laid - first && wait < 0) { wait = .25; tread(first, false); first++; if (first >= laid) first = laid = begin() } else if (laid < Math.min(PRINTS.length, first + want.steps) && wait < 0) { wait = .34; tread(laid, true); laid++ }
    live_(t, dt)
    for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.age += dt; s.x += (s.vx + 5 * Math.sin(s.age * 5 + s.life * 9) - 5 * s.age) * dt; s.y += s.vy * dt; s.vy *= Math.exp(-dt * .5); if (s.age > s.life) { sparks[i] = sparks[sparks.length - 1]; sparks.pop() } }
    for (let i = grains.length - 1; i >= 0; i--) { const s = grains[i]; s.age += dt; if (s.age < 0) continue; if (!s.dust) s.vy = Math.min(s.heavy ? 46 : 20, s.vy + 52 * dt); else s.vy += 5 * dt; s.x += s.vx * dt; s.y += s.vy * dt; if (s.heavy && s.y > s.foot && Math.random() < .6) grains.push({ x: s.x, y: s.foot - 1, vx: rand(-13, 13), vy: rand(-15, -4), age: 0, life: rand(.5, 1.3), foot: s.foot + 6, dust: 1 })
      if (s.age > s.life || s.y > s.foot) { grains[i] = grains[grains.length - 1]; grains.pop() } }
    draw(false); cost.frames++; cost.ms += performance.now() - n
    if (!want.run && live.fall < .004) { live.fall = 0; draw(true); halt(); tell({ asleep: true }) }
  }
  return {
    size(w, h, d) {
      W = w; H = h; dpr = d; canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); frame()
      sow(); if (live.dim >= 0) draw(true)
    },
    set(next) {
      if (next.lit !== undefined && next.lit !== want.lit) live.kick = 1; if (next.steps < want.steps) anew = true; if (next.air && !want.air) Object.assign(air, next.air); Object.assign(want, next)
      if (!timer && want.run && !cfg.held) { last = performance.now(); tick() } else if (!timer) { settle_(); draw(true) }
    },
    again() { build_ = hand_ = alight = 0; easel = null; live.lamp = 0; for (let i = first; i < laid; i++) tread(i, false); first = laid = 0; want.steps = 0; lit.fill(0); heatmap.fill(0) },
    land(data) { landing = data },
    hold(on_) { cfg.held = on_; halt(); if (on_) { live.dim = live.half = live.ember = want.dim; draw(true) } else { last = performance.now(); tick() } },
    play(what) { const t = now(); quiet.till = 0; PLAY[what]?.(t); if (what === 'again') { build_ = hand_ = alight = 0; easel = null; live.lamp = 0; lit.fill(0); heatmap.fill(0) } if (what === 'train') life.train.next = t; if (what === 'slide') life.slide.next = t; if (what === 'pass') life.pass.next = t; if (what === 'look') life.was = -1 },
    bench() { const px = new Uint8Array(4), run = (n, f) => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const a = performance.now(); for (let i = 0; i < n; i++) f(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - a) / n }; draw(true); tell({ bench: { full: run(200, () => draw(true)), flakes: run(200, () => { lastScene = now(); draw(false) }), size: [canvas.width, canvas.height], grid: [cols, rows, k] } }) },
    peek() { draw(true); const px = new Uint8Array(4), out = []; for (const [x, y] of [[.5, .9], [.3, .6], [.7, .3], [.5, .1]]) { gl.readPixels(canvas.width * x | 0, canvas.height * y | 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); out.push([...px.slice(0, 3)].join(',')) } tell({ peek: out, size: [canvas.width, canvas.height] }) },
    lose() { gl.getExtension('WEBGL_lose_context')?.loseContext() },
    end() { over = true; halt(); gl.getExtension('WEBGL_lose_context')?.loseContext() },
    report() { tell({ cost: { ...cost } }); cost.frames = cost.ms = 0 }
  }
}
