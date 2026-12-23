/* ───────────────────────── the page: the drift on the message box, the hour, and the hand ─────────────────────────
 * Runs in the page itself and does nothing while nothing moves. The scene behind it lives in a worker (core.js).
 * Everything it has to know about where it stands comes in through `env`, so the draft and the plugin share it. */
function winterStage(env) {
  const undo = []
  try { return winterStage_(env, undo) } catch (e) { for (const f of undo.reverse()) f(); throw e }
}
function winterStage_(env, undo) {
  const { RAMPS, skyCore, CORDS, PLACE } = env.sky
  const Q = env.query || { has: () => false, get: () => null }
  const SNOW = {
    fps: 30,          // falling snow; divides 60 and 120 evenly, and nearly so 144
    sceneFps: 24,
    lull: 240, lullAway: 25,
    perSecond: 5,     // flakes that land on the box
    depth: 22         // px, a full drift
  }
  const shift = +(Q.get('t') || 0), epoch = performance.timeOrigin - shift * 1000
  const now = () => performance.now() / 1000 + shift
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, mixf = (a, b, t) => a + (b - a) * t, rand = (a, b) => a + Math.random() * (b - a)
  const root = document.documentElement, calm = matchMedia('(prefers-reduced-motion: reduce)')
  const on = (target, type, f, how) => { target.addEventListener(type, f, how); undo.push(() => target.removeEventListener(type, f, how)) }
  let sky = null, skyCost = null, room = PLACE.prints.length, cellPx = 3, gone = false, worker = null, back = null
  const heard = m => { if (m.stands) requestAnimationFrame(() => requestAnimationFrame(() => { if (back) back.style.opacity = '' })); if (m.cost) skyCost = m.cost; if (m.crown !== undefined && !Q.has('crown')) try { env.store.set('crown', [m.crown, Date.now()]) } catch {} if (m.busy !== undefined) busy = m.busy; if (m.saga) try { env.store.set('saga', m.saga) } catch {} if (m.prints) room = m.prints; if (m.cell) { cellPx = m.cell; dirty = true } if (m.error) env.log?.(m.error); if (m.lost && !gone) env.lost?.('the scene lost its graphics context'); env.heard?.(m) }

  async function startSky() {
    const bytes = Uint8Array.from(atob(env.art), c => c.charCodeAt(0)), draw = () => createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    let crown = 0; try { const [v, at_] = env.store.get('crown') || [0, 0]; crown = clamp(v - (Date.now() - at_) / 144e5, 0, 1) } catch {} if (Q.has('crown')) crown = +Q.get('crown')      // how much lay on posts and rails last time, less what the hours took
    let saga = null; try { saga = env.store.get('saga') } catch {}      // what the snowman has been through, and which stories were on last
    const cfg = { crown, saga, ...SNOW, wind: 7, epoch, still: Q.has('still') || calm.matches, again: !!env.again, ...PLACE }      // again: put up anew in the middle of the day, so nobody paints
    back = document.createElement('div'); back.className = 'winter-scene'; back.setAttribute('aria-hidden', 'true'); back.style.cssText = 'position:fixed;inset:0;z-index:-1;pointer-events:none;opacity:0' + (env.again ? ';transition:opacity .9s ease-out' : '')      // an empty canvas is black, so it is shown once something stands on it
    const sheet = () => { const c = document.createElement('canvas'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; back.replaceChildren(c); return c }
    worker = Q.has('page') ? null : await hire()
    if (worker && !gone) {
      const art = await draw(), off = sheet().transferControlToOffscreen()
      if (await ask(worker, { type: 'init', args: [off, { ...cfg, art }] }, [off, art], 6000)) { worker.onmessage = e => heard(e.data); worker.onerror = e => { if (!gone) env.lost?.('the worker stumbled: ' + e.message) }; sky = (type, ...args) => worker.postMessage({ type, args }) } else { worker.terminate(); worker = null }
    }
    if (!sky && !gone) { const art = await draw(); if (!gone) { const core = skyCore(sheet(), { ...cfg, art, cords: CORDS }, heard); if (!core) throw Error('no WebGL2'); sky = (type, ...args) => core[type]?.(...args) } }
    if (gone) { worker?.terminate(); return }
    document.body.prepend(back)
  }
  // Some hosts forbid blob workers, and some workers have no WebGL. Either way the page can draw for itself.
  function ask(w, message, give, ms) {
    return new Promise(done => {
      const end = ok => { clearTimeout(late); w.onerror = w.onmessage = null; done(ok) }, late = setTimeout(end, ms, false)
      w.onerror = () => end(false); w.onmessage = e => { if (e.data === 'up' || e.data.ready) end(true); else if (e.data.error) { env.log?.(e.data.error); end(false) } else heard(e.data) }
      if (message) w.postMessage(message, give)
    })
  }
  async function hire() {
    let url = null, w = null
    try {
      const src = `const M=(${env.module})();let core=null;onmessage=e=>{const{type,args}=e.data;if(type==='init'){try{args[1].cords=M.CORDS;core=M.skyCore(args[0],args[1],m=>postMessage(m));postMessage(core?{ready:1}:{error:'no WebGL2 in the worker'})}catch(x){postMessage({error:String(x)})}return}core&&core[type]&&core[type](...args)};postMessage('up')`
      url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); w = new Worker(url)
      if (await ask(w, null, null, 1500)) return w
    } catch { /* forbidden here */ } finally { if (url) URL.revokeObjectURL(url) }
    w?.terminate(); return null
  }

/* ── the hour. The time zone says roughly where this desk stands; nothing else is asked. ── */
const PLACES = 'Berlin 52 13,Vienna 48 16,Zurich 47 8,Paris 49 2,London 51 0,Dublin 53 -6,Madrid 40 -4,Lisbon 39 -9,Rome 42 12,Amsterdam 52 5,Brussels 51 4,Copenhagen 56 13,Oslo 60 11,Stockholm 59 18,Helsinki 60 25,Warsaw 52 21,Prague 50 14,Budapest 47 19,Athens 38 24,Istanbul 41 29,Moscow 56 38,New_York 41 -74,Toronto 44 -79,Chicago 42 -88,Denver 40 -105,Phoenix 33 -112,Los_Angeles 34 -118,Vancouver 49 -123,Anchorage 61 -150,Mexico_City 19 -99,Bogota 5 -74,Sao_Paulo -24 -47,Buenos_Aires -35 -58,Tokyo 36 140,Seoul 37 127,Shanghai 31 121,Hong_Kong 22 114,Singapore 1 104,Kolkata 22 80,Dubai 25 55,Jerusalem 32 35,Cairo 30 31,Lagos 6 3,Johannesburg -26 28,Sydney -34 151,Melbourne -38 145,Auckland -37 175,Perth -32 116,Brisbane -27 153,Adelaide -35 139,Darwin -12 131,Hobart -43 147,Santiago -33 -71,Montevideo -35 -56,Lima -12 -77,Caracas 10 -67,Panama 9 -80,Havana 23 -82,Halifax 45 -64,Winnipeg 50 -97,Edmonton 54 -113,Honolulu 21 -158,Reykjavik 64 -22,Longyearbyen 78 16,Riga 57 24,Tallinn 59 25,Vilnius 55 25,Kyiv 50 31,Kiev 50 31,Bucharest 44 26,Sofia 43 23,Belgrade 45 20,Zagreb 46 16,Bratislava 48 17,Ljubljana 46 15,Luxembourg 50 6,Casablanca 34 -8,Algiers 37 3,Nairobi -1 37,Accra 6 0,Riyadh 25 47,Tehran 36 51,Karachi 25 67,Calcutta 22 80,Dhaka 24 90,Kathmandu 28 85,Bangkok 14 100,Saigon 11 107,Ho_Chi_Minh 11 107,Jakarta -6 107,Manila 15 121,Taipei 25 121,Yekaterinburg 57 61,Novosibirsk 55 83,Vladivostok 43 132'.split(',').map(p => p.split(' '))
const HERE = (() => {
  const zone = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').split('/').pop(), p = PLACES.find(p => p[0] === zone), y = new Date().getFullYear()
  const [jan, jul] = [0, 6].map(m => -new Date(y, m, 1).getTimezoneOffset() / 60)
  return p ? [Math.abs(p[1]), +p[2]] : [jan > jul ? 35 : jan < jul ? 48 : 15,      // it is always winter at the lake: south of the line it lies as far north as you live south
    Math.min(jan, jul) * 15]
})()
// New Year's Eve as a strength: single rockets from dusk, more of them late, the height of it from five to midnight, stragglers the next evening.
const partyOf = (month, date, h) => month === 12 && date === 31 ? (h < 15.9 ? 0 : h > 23.91 ? 1 : .05 + .25 * ((h - 15.9) / 8) ** 1.6) : month === 1 && date === 1 ? (h < .5 ? 1 : h < 1.5 ? .04 + .5 * (1.5 - h) ** 1.5 : h > 16.8 && h < 22.5 ? .045 : 0) : 0
let sun_ = null, sunKey = ''
function heaven() {      // the sky does not change within ten seconds, so it is not worked out more often
  const key = [state.hour, state.date, state.dark, Date.now() / 1e4 | 0].join(); if (key !== sunKey) { sunKey = key; sun_ = heaven_() }
  return sun_
}
function heaven_() {
  const d = new Date(); if (state.date) d.setMonth(+state.date.split('-')[0] - 1, +state.date.split('-')[1]); if (state.hour !== null) d.setHours(0, state.hour * 60, 0, 0)
  const utc = d.getUTCHours() + d.getUTCMinutes() / 60, day = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, rad = Math.PI / 180, b = 2 * Math.PI * (day - 81) / 365
  const tilt = -23.44 * Math.cos(2 * Math.PI * (day + 10) / 365) * rad, sol = utc + HERE[1] / 15 + (9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)) / 60, turn = ((sol - 12) % 24 + 36) % 24 - 12
  const high = Math.asin(Math.sin(HERE[0] * rad) * Math.sin(tilt) + Math.cos(HERE[0] * rad) * Math.cos(tilt) * Math.cos(turn * 15 * rad)) / rad
  // Light text needs a dark sky. In the dark mode the lake lies further north, in the polar night: the day still passes,
  // but the sun only comes up to the rim at noon. In the light mode it never quite leaves.
  const alt = state.dark ? (high > -9 ? Math.min(-1.9, -9 + (high + 9) * .32) : high) : Math.max(3.2, high)
  const phase = ((d / 864e5 - 10962.76) / 29.530589 % 1 + 1) % 1, m = ((turn - phase * 24) % 24 + 36) % 24 - 12, up = Math.abs(m) / 7      // new moon of 6 January 2000
  const h = d.getHours() + d.getMinutes() / 60
  const az = Math.atan2(Math.sin(turn * 15 * rad), Math.cos(turn * 15 * rad) * Math.sin(HERE[0] * rad) - Math.tan(tilt) * Math.cos(HERE[0] * rad)) / rad      // from the south, towards the west
  const moon = [clamp((m + 7) / 14, 0, 1), .37 - .25 * Math.cos(Math.min(1, up) * Math.PI / 2), phase, clamp((1 - up) * 6, 0, 1)], full = (.5 - .5 * Math.cos(phase * 6.28318)) * moon[3], sunny = clamp((alt + 3) / 6, 0, 1)
  const sky_ = d / 36e5, cloud = clamp(.46 + .34 * Math.sin(sky_ * .37) * Math.sin(sky_ * .113 + 1) + .16 * Math.sin(sky_ * .9 + 2), .08, .9)
  const eve = state.dark ? 0 : clamp((2 - high) / 8, 0, 1)
  return { alt, eve, hour: h, moon, sun: [clamp(.5 + az / 106, -.2, 1.2), 0, clamp((alt + 9) / 6, 0, 1) * (1 - clamp(eve * 1.6, 0, 1))], side: clamp(sunny > .1 ? az / 42 : (moon[0] - .5) * 2.6, -1, 1), shine: Math.max(sunny * .95, clamp(full * 1.25, 0, .95), .30), gloom: (1 - sunny) * (1 - Math.min(1, full * 1.3)) * 1.1,
    cloud: Q.has('cloud') ? +Q.get('cloud') : cloud, village: h >= 16 && h < 22 ? .85 : h >= 22 ? .45 : h < 1 ? .30 : h < 5 ? .10 : h < 8.3 ? .5 : 0, owl: h >= 22 || h < 5 ? 1 : 0, month: d.getMonth() + 1, date: d.getDate(), party: partyOf(d.getMonth() + 1, d.getDate(), h) }
}

/* ── the drift: one height per CSS px along the top of the box ── */
const front = document.createElement('canvas')
front.setAttribute('aria-hidden', 'true'); front.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none'; const fg = front.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false }); if (!fg) throw Error('no WebGL2')
document.body.append(front); undo.push(() => { fg.getExtension('WEBGL_lose_context')?.loseContext(); front.remove() })
on(front, 'webglcontextlost', () => { if (!gone) env.lost?.('the drift lost its graphics context') })
const MARGIN = 90, RISE = 58
const drift = { x: 0, y: 0, w: 0, r: 20, n: 0, tall: 0, h: null, drop: null, limit: null, order: null, age: 0, seed: Math.random() * 1000 }
let loose = [], flying = [], dirty = true, awake = 0, W = 0, H = 0, dpr = 1
let state = { cpu: .1, subs: 0, gpu: 0, steps: 0, fox: Math.random() < .75 ? 1 : 0, work: false, talk: false, fast: false, dark: true, hour: Q.has('h') ? +Q.get('h') : null, date: Q.get('date') || null, veil: [.036, .047, .078], ...env.state }, snowing = true, enabled = state.snow !== false, seen = performance.now(), focused = document.hasFocus()
if (!env.state?.veil && !state.dark) state.veil = [.93, .95, .97]

const nz = Array.from({ length: 512 }, Math.random)
const noise = x => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return mixf(nz[i & 511], nz[(i + 1) & 511], u) }

// Where the wind laid it: a few mounds, no two alike, each with a long back and a short face, and thin places between them.
function mounds(seed) {
  let s = Math.floor(seed * 1e4) % 2147483646 + 1; const r = () => (s = s * 16807 % 2147483647) / 2147483647, out = []; r(); r()
  const main = 1 + Math.floor(r() * 2.4); let x = -.05 + .12 * r()
  while (x < .98) {
    const tall = out.length === main ? 1 : .20 + .52 * r() ** 1.5, wide = (.06 + .20 * tall) * (.75 + .6 * r()), turned = r() < .22
    out.push([x + wide * (turned ? .36 : .64), tall, wide * (turned ? .40 : .78), wide * (turned ? .74 : .36)]); x += wide * (.86 + .5 * r()) + (r() < .35 ? .05 + .07 * r() : 0)
  }
  return u => { let sum = 0; for (const [c, tall, back, face] of out) { const e = u < c ? (c - u) / back : (u - c) / face; if (e < 1) sum += (tall * Math.cos(e * 1.5708) ** (u < c ? 1.7 : 1.15)) ** 3 } return Math.cbrt(sum) }
}
function shape(rect, radius) {
  const n = Math.round(rect.width), old = drift.n ? drift.h : null; if (n < 60) return      // folded away for the moment
  drift.x = rect.left; drift.y = rect.top; drift.tall = rect.height
  if (n === drift.n && radius === drift.r) { drift.w = rect.width; return }
  const h = new Float32Array(n), drop = new Float32Array(n), limit = new Float32Array(n), order = new Float32Array(n)
  let saved = null; const lay = mounds(drift.seed)
  if (!old && !Q.has('fresh')) try { saved = env.store.get('drift'); if (!Array.isArray(saved) || !saved.length || !saved.every(Number.isFinite)) saved = null } catch {}
  for (let i = 0; i < n; i++) {
    const edge = Math.min(i + .5, n - i - .5), inset = radius - edge, u = i / n
    order[i] = noise(i * .0125 + drift.seed * 3.1) * .74 + noise(i * .034 + drift.seed) * .26
    drop[i] = inset > 0 ? radius - Math.sqrt(Math.max(0, radius * radius - inset * inset)) : 0
    limit[i] = SNOW.depth * (.15 + 1.02 * lay(u) + .16 * (noise(u * 9 + drift.seed) - .4)) * clamp((edge - radius * .35) / (radius * 3.2), 0, 1) ** .8
    h[i] = old ? old[Math.min(drift.n - 1, Math.floor(u * drift.n))] : saved ? Math.min(limit[i], (saved[Math.floor(u * saved.length)] || 0) / 10) : 0
  }
  if (saved && !old) drift.age = 80 * clamp(saved.reduce((a, b) => a + b, 0) / saved.length / 10 / (SNOW.depth * .55), 0, 1) || 0
  Object.assign(drift, { n, w: rect.width, r: radius, h, drop, limit, order })
}
// Snow does not start everywhere. A few sheltered places take it first and spread until they meet.
const cap = (i, later = 0) => { const v = clamp((drift.order[i] - 1 + .33 + (drift.age + later) / 80) / .34, 0, 1); return drift.limit[i] * v * v * (3 - 2 * v) }
const crest = i => drift.y + drift.drop[i] - drift.h[i]

// One flake comes to rest: a small crooked heap, never twice the same.
function settle(x, size) {
  const { h, n } = drift, c = Math.round(x - drift.x), half = clamp(size * 1.1, 3, 7), peak = rand(.30, .60) * (size / 4.6), skew = rand(-.5, .5)
  for (let i = Math.max(0, Math.floor(c - half * 1.6)); i <= Math.min(n - 1, c + half * 1.6); i++) {
    const d = (i - c) / half, e = d * (1 + skew * Math.sign(d)), k = Math.max(0, 1 - e * e) * peak * rand(.75, 1.25)
    h[i] += k * clamp((cap(i) - h[i]) * .8, 0, 1)
  }
  dirty = true; awake = Math.max(awake, 6)
}

// Very fine snow, too small to see falling. It only holds where snow already lies, so patches grow at their edges and meet.
function powder(dt) {
  const { h, n } = drift, tries = 30 * dt * n / 700; drift.age = Math.min(140, drift.age + dt)
  for (let k = Math.floor(tries + Math.random()); k > 0; k--) {
    const c = 10 + Math.floor(Math.random() * (n - 20)), room = cap(c) - h[c]
    if (room < .04) continue
    const add = Math.min(room, .85) * rand(.25, .7)
    for (let j = -9; j <= 9; j++) h[c + j] += Math.max(0, Math.min(add * (1 - (j / 10) ** 2), cap(c + j) - h[c + j]))
    dirty = true; awake = Math.max(awake, 3)
  }
}

function relax() {
  const { h, drop, limit, n } = drift, hold = .95
  let moved = 0
  for (let pass = 0; pass < 4; pass++) for (let q = 0; q < n - 1; q++) {
    const i = pass % 2 ? n - 2 - q : q
    const over = (h[i] - drop[i]) - (h[i + 1] - drop[i + 1]), ex = Math.abs(over) - hold
    if (ex > .02 && Math.max(h[i], h[i + 1]) > 1.3) {
      const s = Math.min(ex * .3, over > 0 ? h[i] : h[i + 1]) * Math.sign(over)
      h[i] -= s; h[i + 1] += s; moved = Math.max(moved, Math.abs(s))
    }
  }
  for (let i = 0; i < n; i++) if (limit[i] === 0 && h[i] > .02) {
    const s = Math.min(h[i], .25 + h[i] * .15); h[i] -= s; moved = 1
    if (Math.random() < s * .3) shed(drift.x + i, drift.y + drop[i], 3, i < n / 2 ? -18 : 18, 0)
  }
  for (let i = 3; i < n - 3; i++) if (h[i] > DEEP - 3 && Math.random() < .0016) { const c = h[i] * .22; for (let k = -3; k <= 3; k++) h[i + k] = Math.max(0, h[i + k] - c * (1 - Math.abs(k) / 4)); shed(drift.x + i, crest(i), c * 1.6, rand(-20, 20), 0); moved = 1 }
  if (moved > .01) { dirty = true; awake = Math.max(awake, 4) }
}

/* ── flakes on their way to the box ── */
function choose() {
  const air = (drift.y + 60) / 42
  let best = 0, room = -1
  for (let k = 0; k < 5; k++) { const i = 4 + Math.floor(Math.random() * (drift.n - 8)), left = cap(i, air) - drift.h[i] + Math.random() * .6; if (left > room) { room = left; best = i } }
  return best
}
function launch(when) {
  const i = choose(), z = Math.random() ** 1.6, size = 2.7 + z * 3.4, fall = 32 + z * 22
  // the full height of the sky above the box, so nothing ever appears in mid-air
  flying.push({ i, x: drift.x + i, y: crest(i) + 1, t: when, ph: Math.random() * 6.28, size, fall, tile: Math.random() * 16 | 0, born: now() })
}
let sent = 0
function sendFlying() {
  const d = new Float32Array(flying.length * 8)
  flying.forEach((f, k) => d.set([f.x, f.y, f.t, f.ph, 1, f.size, f.fall, f.tile], k * 8))
  sky?.('land', d); sent = performance.now()
}
let owed = 0
function supply(dt, first) {
  if (!snowing || !drift.n || calm.matches) return
  const air = (drift.y + 60) / 32           // the slowest flake's way down
  if (first) { for (let k = 0; k < SNOW.perSecond * air; k++) launch(now() + 1.2 + Math.random() * air) ; sendFlying(); return }
  owed += SNOW.perSecond * MOODS[mood].heap * dt * clamp(drift.w / 700, .4, 1.3)
  let n = 0
  while (owed >= 1) { owed--; launch(now() + air + Math.random() * 1.5); n++ }
  if (n) sendFlying()
}
function touchdown() {
  const t = now(); let any = false
  for (let k = flying.length - 1; k >= 0; k--) if (flying[k].t <= t) {
    const f = flying[k]
    if (t - f.t < 1) settle(f.x, f.size)
    flying[k] = flying[flying.length - 1]; flying.pop(); any = true
  }
  if (any && performance.now() - sent > 900) sendFlying()
}

/* ── touching it ── */
const DEEP = 32, mouse = { x: -999, y: -999, vx: 0, vy: 0, t: 0, hit: -9999, dir: 1 }, trail = []
let waves = [], ball = null, gust = null, nextGust = now() + 14
const bit = p => { if (loose.length < 320) loose.push({ age: 0, life: 1.6, drag: .7, g: 620, m: 0, ...p }); else if (p.m) lay_(p.x + (p.vx || 0) * rand(.12, .42), p.m, 6) }
// Whatever flies carries its share of the snow, and lies again where it comes down.
function lay_(x, m, half) {
  const c = Math.round(x - drift.x); if (c < 3 || c > drift.n - 4) return; let sum = 0, over = 0
  for (let k = -half; k <= half; k++) sum += 1 - Math.abs(k) / (half + 1)
  for (let k = -half; k <= half; k++) { const i = c + k, add = m * (1 - Math.abs(k) / (half + 1)) / sum; if (i < 2 || i > drift.n - 3) continue; const room = Math.max(0, DEEP - drift.h[i]); drift.h[i] += Math.min(room, add); over += Math.max(0, add - room) }
  dirty = true; awake = Math.max(awake, 24); if (over > .2 && half < 160) lay_(clamp(x, drift.x + 4, drift.x + drift.w - 5), over, half * 2 + 3)      // full here: it slides on to where there is room
}
function shed(x, y, amount, vx, vy) {
  const each = amount / (Math.min(16, Math.ceil(amount / 6)) * 2 + Math.min(16, Math.ceil(amount / 3)) || 1)
  for (let i = Math.min(16, Math.ceil(amount / 6)); i > 0; i--)
    bit({ x: x + rand(-6, 6), y: y + rand(-3, 2), vx: vx * rand(.08, .34) + rand(-30, 30), vy: vy * .1 + rand(-62, 10), r: .7 + 2.4 * Math.random() ** 2.4, age: -rand(0, .10), life: rand(1.6, 2.8), m: each * 2, front: Math.random() < .16 })
  for (let i = Math.min(16, Math.ceil(amount / 3)); i > 0; i--)
    bit({ x: x + rand(-9, 9), y: y + rand(-5, 2), vx: vx * rand(.10, .42) + rand(-38, 38), vy: vy * .12 + rand(-52, 0), r: rand(.45, 1.1), age: -rand(0, .16), life: rand(1.2, 2.6), drag: rand(2.4, 4.2), g: 60, m: each })
}
// Snow that is moved goes somewhere: a slow hand heaps it up ahead, a quick one throws it.
let heap = 0, load = 0, loadX = 0      // load: what a slow hand has just taken and pushes ahead of itself
function flow(dt) { if (load <= 0) return; const m = load < .05 ? load : load * (1 - Math.exp(-dt / .045)); load -= m; pile(loadX, m, 10) }
function pile(x, amount, half) {
  const c = Math.round(x - drift.x), dir = mouse.dir; let over = 0, sum = 0, out = 0
  for (let k = -half; k <= half; k++) sum += 1 - Math.abs(k) / (half + 1)
  for (let k = -half; k <= half; k++) {
    const i = c + k, add = amount * (1 - Math.abs(k) / (half + 1)) / sum
    if (i < 2 || i > drift.n - 3) { out += add; continue }
    const room = Math.max(0, DEEP - drift.h[i]); drift.h[i] += Math.min(room, add); over += Math.max(0, add - room)
  }
  // What finds no room moves on to where there is some. Only a real heap breaks off, and then as one lump.
  // Past the end of the box it goes over the edge and falls beside it.
  if (over > .3 && half < 150 && c > 1 && c < drift.n - 2) pile(x + dir * half * .8, over, Math.round(half * 1.7) + 2); else out += over
  heap += out; if (heap > 22) { const left = c < drift.n / 2, X = left ? drift.x - 3 : drift.x + drift.w + 3; shed(X, drift.y + drift.r * .4, heap, (left ? -1 : 1) * Math.max(50, Math.abs(mouse.vx) * .4), 0); heap = 0 }
  dirty = true; awake = 60; wake()
}
function carve(x, y, rad, force) {
  let taken = 0
  for (let i = Math.max(0, Math.floor(x - rad - drift.x)); i <= Math.min(drift.n - 1, x + rad - drift.x); i++) {
    const dx = drift.x + i - x, reach = Math.sqrt(Math.max(0, rad * rad - dx * dx)), base = drift.y + drift.drop[i]
    if (y - reach > base) continue
    const keep = clamp(base - (y + reach), 0, drift.h[i]), cut = (drift.h[i] - keep) * force * (.85 + .3 * noise(i * .4))
    drift.h[i] = Math.max(0, drift.h[i] - cut); taken += cut; if (shown.length === drift.n && shown[i] > drift.h[i]) shown[i] = drift.h[i]      // what the hand touches is gone in the same picture
  }
  if (taken > .05) { dirty = true; awake = 60; wake() }
  return taken
}
const inSnow = (x, y) => { const i = Math.round(x - drift.x); return i > 2 && i < drift.n - 3 && y > drift.y - drift.h[i] - 9 && y < drift.y + 5 && drift.h[i] > 1.6 }
function brush(x, y, speed, rad) {
  if (!drift.n || x < drift.x - rad || x > drift.x + drift.w + rad || y > drift.y + 8 || y < drift.y - 34 - rad) return
  const quick = clamp((speed - 90) / 900, 0, 1), taken = carve(x, y, rad, clamp(.18 + speed / 700, .18, .95))
  if (taken < .05) return
  mouse.hit = performance.now(); const dir = mouse.dir      // while a hand is in it, the snow keeps up with every picture
  if (quick < .12) { load += taken; loadX = x + dir * (rad + 7) } else pile(x + dir * (rad + 5), taken * (.90 - .78 * quick), 6)
  const thrown = quick < .12 ? 0 : taken * (.04 + .82 * quick)
  if (thrown > .5) shed(x + dir * rad * .6, drift.y - 5, thrown, mouse.vx, mouse.vy - 260 * quick)
  wake()
}
// A knock travels: the snow hops as it passes and loses a little.
function knock(x, strength) { if (!calm.matches && drift.n) { waves.push({ x: clamp(x - drift.x, 0, drift.n), t: 0, s: strength, done: 0 }); wake() } }
const PACE = 640
function runWaves(dt) {
  for (const w of waves) {
    w.t += dt; const to = w.t * PACE
    for (let r = w.done; r < to; r += 5) for (const i of r < 1 ? [Math.round(w.x)] : [Math.round(w.x - r), Math.round(w.x + r)]) {
      if (i < 5 || i > drift.n - 6 || drift.h[i] < 1.8 || Math.random() > w.s * .42) continue
      let t = 0; const cut = drift.h[i] * rand(.08, .30) * w.s
      for (let k = -4; k <= 4; k++) { const c = Math.min(drift.h[i + k], cut * (1 - Math.abs(k) / 5)); drift.h[i + k] -= c; t += c }
      shed(drift.x + i, crest(i), t, Math.sign(i - w.x) * 60, -120 * w.s)
    }
    w.done = to; dirty = true; awake = Math.max(awake, 12)
  }
  waves = waves.filter(w => w.done < drift.n + 260)
}
function lift(i) {
  let up = 0
  for (const w of waves) { const far = Math.abs(i - w.x), a = w.t - far / PACE; if (a > 0 && a < .34) up += w.s * 9 * Math.sin(a / .34 * Math.PI) * (1 - .55 * far / drift.n) }
  return Math.min(9, up)
}
// Typing: the box trembles under each key, and a crumb lets go of the lip above the caret.
let fast = 0, lastKey = 0
function tremble(field) {
  if (!drift.n || calm.matches) return
  const t = now(); fast = Math.max(0, fast - (t - lastKey) * 5) + 1; lastKey = t
  const x = env.caret(field) + rand(-14, 14)
  const i = clamp(Math.round(x - drift.x), 4, drift.n - 5)
  if (drift.h[i] > 1.4) { const c = Math.min(drift.h[i] * .12, .9); for (let k = -2; k <= 2; k++) drift.h[i + k] = Math.max(0, drift.h[i + k] - c * (1 - Math.abs(k) / 3)); if (Math.random() < .6) bit({ x, y: drift.y + 2, vx: rand(-8, 8), vy: rand(-14, 6), r: rand(.6, 1.7), life: rand(1.2, 2) }); dirty = true; awake = Math.max(awake, 14); wake() }
  if (fast > 16) { fast = 0; knock(x, .22) }
}
// Press into the snow and hold: a snowball. Let go to throw it.
function grab(x, y) {
  const taken = carve(x, Math.max(y, drift.y - 6), 12, .95)
  if (taken < 8) { if (taken) shed(x, drift.y - 4, taken, 0, 0); return false }
  if (ball) shed(ball.x, ball.y, ball.m, ball.vx, ball.vy)      // one that is still flying comes apart
  ball = { x, y, vx: 0, vy: 0, r: clamp(2.6 + Math.sqrt(taken) * .42, 4, 9), held: true, turn: 0, m: taken }
  hold(true); shed(x, drift.y - 4, 5, 0, -60); wake(); return true
}
function splat(x, y, vx, vy, r) {
  for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, v = rand(20, 150); bit({ x: x + Math.cos(a) * r * .6, y: y + Math.sin(a) * r * .6, vx: vx * .16 + Math.cos(a) * v, vy: -Math.abs(vy) * .12 + Math.sin(a) * v * .8 - 40, r: i % 3 ? rand(.5, 1.2) : rand(1.2, 2.8), life: rand(.7, 2), drag: i % 3 ? 3 : .8, g: i % 3 ? 110 : 620 }) }
}
function moveBall(dt) {
  if (!ball) return
  if (ball.held) {
    const k = 1 - Math.exp(-dt / .010), dx = mouse.x - ball.x, dy = mouse.y - ball.y; ball.x += dx * k; ball.y += dy * k; let more = 0
    if (inSnow(ball.x, ball.y + ball.r)) { more = carve(ball.x, ball.y + ball.r, ball.r + 2, .4); ball.m += more; ball.r = Math.min(13, ball.r + Math.sqrt(more) * .035) }      // rolling it makes it grow
    ball.still = Math.abs(dx) + Math.abs(dy) < .3 && more < .05; if (!ball.still) dirty = true; return      // in a hand that rests it costs nothing
  }
  dirty = true
  const y0 = ball.y
  ball.vy += 1050 * dt; ball.x += ball.vx * dt; ball.y += ball.vy * dt
  if (Math.random() < .22) bit({ x: ball.x + rand(-5, 5), y: ball.y + rand(-5, 5), vx: ball.vx * .2, vy: ball.vy * .1, r: rand(.4, .9), life: .8, drag: 3, g: 70 })
  const i = Math.round(ball.x - drift.x), over = i > 3 && i < drift.n - 4
  if (over && ball.vy > 0 && y0 + ball.r <= crest(i) + 10 && ball.y + ball.r > crest(i)) {
    const { r, vx, vy, x, m } = ball; ball = null
    splat(x, crest(i), vx, vy, r); lay_(x + vx * .012, m * .92, Math.round(r * 1.5)); knock(x, clamp(vy / 1500, .08, .55)); return
  }
  if (ball.x < -30 || ball.x > W + 30 || ball.y > H + 30) { if (ball.y < H) splat(clamp(ball.x, 2, W - 2), ball.y, -ball.vx * .6, ball.vy, ball.r); ball = null }
}
// Now and then the wind takes a veil of powder off the crest.
function blow(dt) {
  const t = now()
  if (!gust && t > nextGust && snowing && !calm.matches) { gust = { t: 0, x: rand(.05, .55) }; nextGust = t + rand(18, 42) }
  if (!gust) return
  gust.t += dt; if (gust.t > 1.7) { gust = null; return }
  if (Math.random() < 34 * dt) {
    const i = clamp(Math.round((gust.x + gust.t * .22 + rand(-.07, .07)) * drift.n), 5, drift.n - 6)
    if (drift.h[i] > 3) { drift.h[i] -= .22; bit({ x: drift.x + i, y: crest(i), vx: rand(45, 120), vy: rand(-26, -4), r: rand(.35, .8), life: rand(.9, 2), drag: .55, g: 16 }); dirty = true }
  }
  wake()
}

/* ── the hand, the keys ── */
// Words and buttons keep their pointer. Snow can only be picked up where there is nothing to press and nothing to read.
const letter = e => {
  const r = document.caretRangeFromPoint?.(e.clientX, e.clientY), n = r?.startContainer; if (n?.nodeType !== 3 || !n.data.trim()) return false
  const s = document.createRange(); s.setStart(n, Math.max(0, r.startOffset - 1)); s.setEnd(n, Math.min(n.length, r.startOffset + 1))
  for (const q of s.getClientRects()) if (e.clientX > q.left - 3 && e.clientX < q.right + 3 && e.clientY > q.top - 2 && e.clientY < q.bottom + 2) return true
  return false
}
// What Hermes shows as pressable, whatever it is made of. Asked once for each thing, and not while our own hand is the pointer.
const press_ = new WeakMap(), pressable = e => { let is = press_.get(e); if (is === undefined) { lend(null); press_.set(e, is = /pointer|text|resize|grab|help/.test(getComputedStyle(e).cursor)) } return is }
// The open hand over loose snow. In a long conversation every question to the page is paid for by thousands of elements, so a hand that moves asks nothing.
// Only one that rests on the snow for a moment could mean to pick some up, and only the one small thing under it gets the cursor.
let lent = null, had_ = '', rested = 0
function lend(el) { if (el === lent) return; if (lent) lent.style.cursor = had_; lent = el; if (el) { had_ = el.style.cursor; el.style.cursor = 'grab' } }
function reach(e) {
  const there = inSnow(e.clientX, e.clientY), at_ = { target: e.target, clientX: e.clientX, clientY: e.clientY }; clearTimeout(rested)
  if (lent && (!there || e.target !== lent)) lend(null)
  if (there && !lent) rested = setTimeout(() => { if (!gone && !ball && inSnow(at_.clientX, at_.clientY) && at_.target instanceof HTMLElement && at_.target.isConnected && !taken_(at_) && at_.target.getElementsByTagName('*').length < 300) lend(at_.target) }, 140)
}
// While a ball is in the hand, the pointer belongs to the snow: its own layer lies on top and takes it.
const hold = on_ => { clearTimeout(rested); lend(null); front.style.pointerEvents = on_ ? 'auto' : 'none'; front.style.cursor = on_ ? 'grabbing' : '' }
const shut = e => e.target === root || e.target === document.body || getComputedStyle(document.body).pointerEvents === 'none' || !!document.querySelector('[role=menu],[role=dialog],[role=alertdialog],[data-slot=composer-completion-drawer]')      // a menu or a dialog is open: the next press belongs to it
const taken_ = e => e.target instanceof Element && (shut(e) || pressable(e.target) || e.target.closest('button,a,input,select,textarea,summary,label,video,audio,iframe,webview,[contenteditable=true],[role=button],[role=menuitem],[role=option],[role=switch],[role=checkbox],[role=radio],[role=slider],[role=separator],[role=tab],[role=dialog],[role=alertdialog],[role=menu],[role=listbox]') || env.over?.(e.target) || letter(e))
on(window, 'pointermove', e => {
  present(); if (!e.isPrimary || ball?.held && e.pointerId !== ball.id) return
  if (ball?.held && !(e.buttons & 1)) release(e, true)      // the button came up where nobody could hear it
  const t = performance.now(), dt = Math.max(1, t - mouse.t) / 1000, x0 = mouse.x, y0 = mouse.y
  // A slow mouse moves in whole pixels: from one picture to the next that reads as a stop, a blow, a stop. Over a tenth of a second it is a pace.
  if (dt >= .12) trail.length = 0; trail.push([e.clientX, e.clientY, t]); while (trail.length > 2 && t - trail[0][2] > 100) trail.shift()
  { const [x, y, then] = trail[0], d = Math.max(.04, (t - then) / 1000); mouse.vx = (e.clientX - x) / d; mouse.vy = (e.clientY - y) / d; if (mouse.vx * mouse.dir < -14) mouse.dir = -mouse.dir }
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.t = t
  if (!drift.n) return
  if (!ball && !calm.matches) reach(e)
  if (ball) return wake()
  if (dt >= .12 || calm.matches) return
  const near = y => y > drift.y - 60 && y < drift.y + 25
  if (!near(mouse.y) && !near(y0)) return
  const speed = Math.hypot(mouse.vx, mouse.vy), n = clamp(Math.ceil(Math.hypot(mouse.x - x0, mouse.y - y0) / 4), 1, 30)
  for (let s = 1; s <= n; s++) brush(mixf(x0, mouse.x, s / n), mixf(y0, mouse.y, s / n), speed, 9)
}, { capture: true, passive: true })
on(window, 'pointerdown', e => {
  present(); if (!e.isPrimary) return; if (ball?.held) release(null, true)
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.t = performance.now(); mouse.vx = mouse.vy = 0; trail.length = 0; trail.push([mouse.x, mouse.y, mouse.t])      // a throw begins here, not on the way here
  if (calm.matches || !drift.n || e.button || e.ctrlKey) return      // Control opens a menu on a Mac
  if (inSnow(e.clientX, e.clientY) && !taken_(e) && grab(e.clientX, e.clientY)) { e.preventDefault(); ball.id = e.pointerId } else if (box?.contains(e.target)) knock(e.clientX, .16)
}, { capture: true })
const release = (e, drop) => {
  if (!ball?.held || (e?.pointerId !== undefined && e.pointerId !== ball.id)) return
  const still = drop || performance.now() - mouse.t > 90; if (e?.type === 'pointerup') { ball.x = e.clientX; ball.y = e.clientY }
  ball.held = ball.still = false; ball.vx = still ? 0 : clamp(mouse.vx * .7, -950, 950); ball.vy = still ? 0 : clamp(mouse.vy * .7, -760, 800)
  hold(false); wake()
}
on(window, 'pointerup', e => release(e), true); on(window, 'pointercancel', e => release(e, true), true)
on(window, 'input', e => { present(); if (box?.contains(e.target)) tremble(e.target); if (!state.talk && !draft) look() }, true)
on(window, 'keydown', () => present(), { capture: true, passive: true }); on(window, 'wheel', () => present(), { capture: true, passive: true })

/* ── painting the drift ── */
const DRIFT_V = `#version 300 es
in vec2 aPos; uniform vec4 uQuad; uniform vec2 uView; out vec2 vP;
void main() { vP = mix(uQuad.xy, uQuad.zw, aPos); gl_Position = vec4(vP.x / uView.x * 2. - 1., 1. - vP.y / uView.y * 2., 0., 1.); }`
const DRIFT_F = `#version 300 es
precision highp float; in vec2 vP; out vec4 o;
uniform vec2 uArea; uniform float uCell; uniform vec3 uTone[7];
uniform highp sampler2D uH; uniform float uN, uDpr, uWork, uSeed, uDim, uSide, uOld, uTime; uniform vec2 uAt;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
vec2 raw(float i) { return texelFetch(uH, ivec2(int(clamp(i, 0., uN - 1.)), 0), 0).rg; }
vec2 at(float x) { x -= .5; float f = fract(x); return mix(raw(floor(x)), raw(floor(x) + 1.), f); }
float soft(float x) { return (at(x - 1.6).x + at(x).x * 2. + at(x + 1.6).x) * .25; }
float calm(float x) { x = clamp(x - .5, 0., uN - 1.); float f = fract(x); return mix(texelFetch(uH, ivec2(int(x), 0), 0).b, texelFetch(uH, ivec2(min(int(x) + 1, int(uN) - 1), 0), 0).b, f); }
void main() {
  vec2 P = (floor((vP + uArea) / uCell) + .5) * uCell - uArea;
  float x = P.x - uAt.x, y = uAt.y - P.y;                 // y grows upwards from the top edge
  if (x < -3. || x > uN + 3.) discard;
  float base = -at(x).y;
  float lift = max(y - base, 0.);
  float xs = x - lift * .32;                                // crests lean over with the wind
  // a thin dusting keeps every grain; the deeper it lies, the rounder it gets
  float h0 = soft(xs);
  float round_ = (h0 * 2. + soft(xs - 5.) * 1.6 + soft(xs + 5.) * 1.6 + soft(xs - 11.) + soft(xs + 11.) + soft(xs - 18.) * .5 + soft(xs + 18.) * .5) / 8.2;
  float h = mix(h0, round_, .82) + (vn(vec2(x * .8 + uSeed, y)) - .5) * .35 * smoothstep(1.5, 4., h0);
  // it leans over the edge in a few tongues, the heavier the lower, and is trimmed close between them
  float lip = smoothstep(.50, .80, vn(vec2(x * .0165 + uSeed, 3.))), curl = vn(vec2(x * .075 + uSeed * 2., 8.));
  float hang = .4 + min(6., lip * (soft(x) * .30 + 1.2) * (.55 + .75 * curl));
  float col = floor(P.x / uCell), crumb = step(.94, hash(vec2(col, uSeed))) * uCell * smoothstep(3., 6., h0);      // single lumps on the crest
  float crest = base + h + crumb, foot = base - hang * smoothstep(1., 5., soft(x)) - .5;
  float a = step(y, crest) * step(foot, y) * (h > uCell * .95 ? 1. : step(vn(vec2(col * .83 + uSeed, 1.)) * .55 + hash(vec2(col, uSeed)) * .5, h / uCell));      // grains first, then a cover
  if (h < uCell * .95) a *= step(y, base + uCell);
  // small icicles, only under the heavy tongues and only once the snow is old
  float ice_ = 0., tip = 0.; if (a < .5 && uOld > .05 && y < foot && y > foot - 13.) {      // three needles to a tongue, one long, two short
    float slot = floor(x / 58.), mid = (slot + .25 + .5 * hash(vec2(slot, uSeed + 5.))) * 58., full = (4.5 + 7. * hash(vec2(slot, uSeed + 9.))) * uOld * step(.40, hash(vec2(slot, uSeed + 2.))) * smoothstep(.30, .75, lip) * smoothstep(4., 8., soft(mid));
    for (int i = -1; i < 2; i++) { float X = floor(mid / uCell) + float(i) * (i < 0 ? 2. : 3.), long_ = full * (i == 0 ? 1. : i < 0 ? .62 : .40); if (abs(X - floor(x / uCell)) < .5 && long_ > uCell * 1.4 && foot - y < long_) { ice_ = 1.; tip = (foot - y) / long_; } }
  }
  float shade = step(foot - uCell * 1.2, y) * step(y, foot) * step(4., soft(x)) * .30 * (1. - ice_);      // one row of shadow on the box
  if (a + shade + ice_ < .003) discard;
  // One light, from where the moon or the sun stands. A mound is lit on that side, throws its shadow over what lies behind it, and only
  // then come the small things. Whole masses in whole tones: rows of equal thickness would be a cake.
  float sgn = uSide < 0. ? -1. : 1., slope = (calm(xs + 7.) - calm(xs - 7.)) / 14., over = 0., up = y - base;
  for (int i = 1; i < 7; i++) { float d = float(i) * 5.; over = max(over, calm(x + sgn * d) - d * mix(.40, .20, abs(uSide)) - calm(x)); }      // what stands between this place and the light
  float faces = (.62 - slope * sgn * (.5 + .9 * abs(uSide))) / sqrt(1. + slope * slope), deep = (crest - y) / uCell, body = up / max(h, uCell);
  float form = vn(vec2(x * .034 + uSeed * 3., up * .085 + 2.)) * .65 + vn(vec2(x * .10 + uSeed, up * .20 + 7.)) * .35;      // soft hollows inside
  float lit = .36 + faces * .62 + (form - .5) * .52 - clamp(over * .10, 0., .30) - (1. - smoothstep(.0, .55, body)) * .20 * smoothstep(3., 9., h);
  if (deep < 1.05) lit += faces > .42 ? .22 : .06; else if (deep < 2.05 && faces > .60) lit += .10;
  if (y < base) lit = min(lit, .36 + .22 * curl);      // what hangs over turns away from the light
  if (y < foot + uCell) lit -= .12;
  int tone = int(clamp(floor(lit * 7.), 0., 6.));
  vec3 c = uTone[tone];
  float glint = hash(vec2(col * 1.7 + 3., floor(P.y / uCell) + floor(uTime * .35 + hash(vec2(col, 4.)) * 7.) * 31.)); if (glint > .988 && lit > .62 && deep < 4.) c = mix(c, vec3(1.), .75);
  if (ice_ > .5) { a = 1.; c = tip < .45 ? uTone[4] : tip < .8 ? uTone[5] : uTone[6]; }
  float in_ = exp(-max(y - base, 0.) / 3.4) * uWork * (.55 + .45 * vn(vec2(x * .021 + 4., uSeed)));
  c = mix(c, vec3(1., .74, .46), floor(in_ * 4. + .5) / 4. * .6); c *= mix(.72, 1., uDim);
  float A = a + shade * (1. - a);
  o = vec4(c * a + uTone[0] * shade * (1. - a), A);      // its shadow is blue like every shadow on snow, not grey
}`
const BIT_V = `#version 300 es
in vec2 aPos; in vec4 aBit; uniform vec2 uArea; uniform float uCell; uniform vec2 uView; uniform float uDpr; out float vA; out float vR;
void main() { vR = aBit.z; gl_Position = vec4(aBit.x / uView.x * 2. - 1., 1. - aBit.y / uView.y * 2., 0., 1.); float n = max(1., floor(aBit.z * 2. / uCell + .5)); vec2 g = (floor((aBit.xy + uArea) / uCell - (n - 1.) * .5) + n * .5) * uCell - uArea; gl_Position = vec4(g.x / uView.x * 2. - 1., 1. - g.y / uView.y * 2., 0., 1.); gl_PointSize = n * uCell * uDpr; vA = aBit.w; }`
const BIT_F = `#version 300 es
precision highp float; in float vA; in float vR; out vec4 o; uniform vec3 uTone[5]; uniform float uCell;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec2 q = gl_PointCoord * 2. - 1.; float an = atan(q.y, q.x), big = smoothstep(1.6, 4., vR);
  float d = length(q) * (1. + big * (.035 * sin(an * 3. + vR * 9.) + .02 * sin(an * 5. + 2.)));      // packed by hand, not turned on a lathe
  float n = max(1., floor(vR * 2. / uCell + .5)); vec2 g = floor(gl_PointCoord * n) + .5, e = g / n * 2. - 1.;
  float round_ = n < 3. ? 1. : step(length(e), 1.02), a = round_ * (n > 2.5 ? 1. : step(.25, vA));
  int tone = n < 2.5 ? 4 : e.y * .8 - e.x * .35 > .45 ? 1 : e.y * .8 - e.x * .35 > .05 ? 2 : e.y * .8 - e.x * .35 > -.45 ? 3 : 4;
  o = vec4(uTone[tone] * a, a);
}`
const program = (v, f) => {
  const p = fg.createProgram()
  for (const [t, s] of [[fg.VERTEX_SHADER, v], [fg.FRAGMENT_SHADER, f]]) {
    const o = fg.createShader(t); fg.shaderSource(o, s); fg.compileShader(o)
    if (!fg.getShaderParameter(o, fg.COMPILE_STATUS)) throw Error(fg.getShaderInfoLog(o)); fg.attachShader(p, o)
  }
  fg.linkProgram(p); return p
}
const pd = program(DRIFT_V, DRIFT_F), pb = program(BIT_V, BIT_F), names = new Map(), U = (p, n) => { let m = names.get(p); if (!m) names.set(p, m = {}); return n in m ? m[n] : (m[n] = fg.getUniformLocation(p, n)) }
const vd = fg.createVertexArray(), vb = fg.createVertexArray(), bits = fg.createBuffer(), ht = fg.createTexture()
fg.bindVertexArray(vd); fg.bindBuffer(fg.ARRAY_BUFFER, fg.createBuffer()); fg.bufferData(fg.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), fg.STATIC_DRAW)
fg.enableVertexAttribArray(fg.getAttribLocation(pd, 'aPos')); fg.vertexAttribPointer(fg.getAttribLocation(pd, 'aPos'), 2, fg.FLOAT, false, 0, 0)
fg.bindVertexArray(vb); fg.bindBuffer(fg.ARRAY_BUFFER, bits); fg.enableVertexAttribArray(fg.getAttribLocation(pb, 'aBit')); fg.vertexAttribPointer(fg.getAttribLocation(pb, 'aBit'), 4, fg.FLOAT, false, 0, 0)
fg.bindTexture(fg.TEXTURE_2D, ht); fg.texParameteri(fg.TEXTURE_2D, fg.TEXTURE_MIN_FILTER, fg.NEAREST); fg.texParameteri(fg.TEXTURE_2D, fg.TEXTURE_MAG_FILTER, fg.NEAREST)
let area = { x: 0, y: 0, w: 0, h: 0 }, glow = 0, wasLoose = false, shown = new Float32Array(0), calmer = new Float32Array(0), shownAt = 0
let row = new Float32Array(0), half_ = row, soft_ = row, rowSent = 0
const blur_ = (q, o) => { const n = q.length, R = 8; let sum = 0; for (let i = -R; i <= R; i++) sum += q[clamp(i, 0, n - 1)]; for (let i = 0; i < n; i++) { o[i] = sum / (2 * R + 1); sum += q[Math.min(n - 1, i + R + 1)] - q[Math.max(0, i - R)] } return o }, blur = a => blur_(blur_(a, half_), soft_)
function place() {
  const x = ball ? 0 : Math.max(0, Math.floor(drift.x - MARGIN)), y = ball ? 0 : Math.max(0, Math.floor(drift.y - RISE))
  const w = (ball ? W : Math.min(W, Math.ceil(drift.x + drift.w + MARGIN))) - x, h = H - y
  if (x === area.x && y === area.y && w === area.w && h === area.h && front.width === Math.round(w * dpr)) return
  area = { x, y, w, h }; front.width = Math.round(w * dpr); front.height = Math.round(h * dpr)
  Object.assign(front.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', zIndex: env.layer || 5 }); dirty = true
}
let tint = 1, tintAt = 0
function paint() {
  dirty = false; front.style.visibility = drift.n ? 'visible' : 'hidden'; if (!drift.n) { wasLoose = false; return } place()
  const { n, h, drop } = drift; if (row.length !== n * 4) { row = new Float32Array(n * 4); half_ = new Float32Array(n); soft_ = new Float32Array(n) }
  const d = row, t_ = performance.now(), k_ = 1 - Math.exp(-Math.min(120, t_ - shownAt) / 60); shownAt = t_
  { const to = (state.talk || draft) && state.dark ? .4 : 1; tint += (to - tint) * (1 - Math.exp(-Math.min(400, t_ - tintAt) / 300)); tintAt = t_; if (Math.abs(to - tint) > .01) { dirty = true; awake = Math.max(awake, 3) } else tint = to }
  if (shown.length !== n) shown = Float32Array.from(h); let off = 0; for (let i = 0; i < n; i++) { const e = h[i] - shown[i]; shown[i] = Math.abs(e) < .03 ? h[i] : shown[i] + e * k_; off = Math.max(off, Math.abs(h[i] - shown[i])) }
  // Light falls on a calmer shape than the hand makes: blurred over a few cells and slower. Read from the live one, whole columns would change
  // their tone with every nudge and change it back again.
  if (calmer.length !== n) { calmer = Float32Array.from(blur(shown)) } else { const to = blur(shown), q_ = 1 - Math.exp(-k_ / (1 - k_ + 1e-6) * .30); for (let i = 0; i < n; i++) { const e = to[i] - calmer[i]; calmer[i] = Math.abs(e) < .04 ? to[i] : calmer[i] + e * q_; off = Math.max(off, Math.abs(to[i] - calmer[i]) * .6) } }
  if (off > .05) { dirty = true; awake = Math.max(awake, 11) }
  for (let i = 0; i < n; i++) { d[i * 4 + 2] = calmer[i]; d[i * 4] = shown[i] + (waves.length && h[i] > .8 ? lift(i) * Math.min(1, h[i] / 4) : 0); d[i * 4 + 1] = drop[i] }
  fg.viewport(0, 0, front.width, front.height); fg.clearColor(0, 0, 0, 0); fg.clear(fg.COLOR_BUFFER_BIT)
  fg.enable(fg.BLEND); fg.blendFunc(fg.ONE, fg.ONE_MINUS_SRC_ALPHA)
  if (rowSent === n) fg.texSubImage2D(fg.TEXTURE_2D, 0, 0, 0, n, 1, fg.RGBA, fg.FLOAT, d); else { rowSent = n; fg.texImage2D(fg.TEXTURE_2D, 0, fg.RGBA32F, n, 1, 0, fg.RGBA, fg.FLOAT, d) }
  fg.useProgram(pd); fg.bindVertexArray(vd)
  const ax = drift.x - area.x, ay = drift.y - area.y
  fg.uniform4f(U(pd, 'uQuad'), ax - 4, Math.max(0, ay - RISE), ax + n + 4, ay + drift.r + 12)
  fg.uniform2f(U(pd, 'uView'), area.w, area.h); fg.uniform2f(U(pd, 'uAt'), ax, ay)
  fg.uniform1f(U(pd, 'uN'), n); fg.uniform1f(U(pd, 'uDpr'), dpr); fg.uniform1f(U(pd, 'uWork'), glow * (state.dark ? 1 : .35)); fg.uniform1f(U(pd, 'uSeed'), drift.seed % 97); fg.uniform1f(U(pd, 'uDim'), tint)
  const sky_ = heaven(), tones = RAMPS(sky_.alt, sky_.eve).land, tone5 = [tones[5], tones[7], tones[9], tones[11], tones[13]].flat(), tone7 = (state.dark ? [4, 6, 7, 9, 10, 11, 13] : [5, 7, 8, 9, 11, 12, 14]).map(i => tones[i]).flat()
  fg.uniform1f(U(pd, 'uSide'), sky_.side); fg.uniform1f(U(pd, 'uOld'), clamp((drift.age - 70) / 70, 0, 1)); fg.uniform1f(U(pd, 'uTime'), now() % 1000)
  for (const p of [pd, pb]) { fg.useProgram(p); fg.uniform3fv(U(p, 'uTone'), p === pd ? tone7 : tone5); fg.uniform1f(U(p, 'uCell'), cellPx); fg.uniform2f(U(p, 'uArea'), area.x, area.y) }
  fg.useProgram(pd); fg.drawArrays(fg.TRIANGLE_STRIP, 0, 4)
  if (loose.length || ball) {
    const b = new Float32Array((loose.length + (ball ? 1 : 0)) * 4)
    if (ball) b.set([ball.x - area.x, ball.y - area.y, ball.r, 1], loose.length * 4)
    loose.forEach((p, i) => { const left = 1 - p.age / p.life; b.set([p.x - area.x, p.y - area.y, p.r, p.age < 0 ? 0 : Math.min(1, left * 2) * (p.g > 100 ? .9 : .5)], i * 4) })
    fg.useProgram(pb); fg.bindVertexArray(vb); fg.bindBuffer(fg.ARRAY_BUFFER, bits); fg.bufferData(fg.ARRAY_BUFFER, b, fg.DYNAMIC_DRAW)
    fg.uniform2f(U(pb, 'uView'), area.w, area.h); fg.uniform1f(U(pb, 'uDpr'), dpr); fg.drawArrays(fg.POINTS, 0, loose.length + (ball ? 1 : 0))
  }
  wasLoose = loose.length > 0; painted++
}

/* ── where the box is. It moves: a longer draft, another chat, a panel that opens ── */
let box = null, sides = [0, 0], words = null, draft = false, wrote = -1e9      // draft: something stands in the box of a chat that is still empty
const watch = new ResizeObserver(() => look()); undo.push(() => watch.disconnect())
function look() {
  if (gone) return
  const was = box, talk = state.talk, w = sides.join(); let found = enabled ? env.box(ball?.held && !state.page ? box : null) : null      // the hand's own layer lies over the box while it holds a ball
  const page = state.page; if (env.talk) state.talk = env.talk(); if (env.page) state.page = env.page(); sides = env.sides()
  const began = draft, c_ = performance.now(); if (!state.talk && env.draft?.()) wrote = c_
  draft = !state.talk && c_ - wrote < (state.work ? 15000 : 2600)      // the light stays down until the message has reached the conversation; a draft wiped out lets it come back after a moment
  const said = String(words); words = !state.talk && env.words ? env.words() : null
  if (found?.el !== was) { if (was) watch.unobserve(was); box = found?.el || null; if (box) watch.observe(box) }
  if (found && found.rect.width < 60) found = null
  if (found) follow(found); else if (drift.n) { save(); drift.n = 0; drift.h = null; flying = []; loose = []; waves = []; gust = null; awake = 0; ball = null; hold(false); sky?.('land', new Float32Array(0)); dirty = true }
  if (talk !== state.talk || began !== draft || page !== state.page || w !== sides.join() || said !== String(words) || !!was !== !!box) { tellSky(); dirty = true; wake() }
}
function follow({ rect, radius }) {
  const { x, y, w, n } = drift, dx = rect.left - x, dy = rect.top - y; if (n && !dx && !dy && rect.width === w && radius === drift.r) return
  moved = performance.now(); shape(rect, radius); dirty = true
  if (!n) { supply(0, true); return }
  // Flakes in the air keep their way. Only where and when they come to rest is worked out anew.
  const t = now()
  flying = flying.filter(f => {
    const later = dy / f.fall, ph = f.ph - .6 * later, X = f.x + 5 * later + 13 * (Math.sin(ph) - Math.sin(f.ph)), i = Math.round(X - drift.x)
    if (f.t + later < t || i < 4 || i > drift.n - 5) return false
    Object.assign(f, { i, x: X, y: f.y + dy, t: f.t + later, ph }); return true
  })
  sendFlying(); wake()
}

/* ── time: every frame only while something moves, else a few times a second ── */
let raf = 0, last = performance.now(), painted = 0, mainMs = 0, lastPaint = 0, beat = 0, slid = 0
function step(dt) {
  if (!drift.n) { loose = []; waves = []; gust = null; awake = 0; return }      // nothing here to keep awake for
  touchdown()
  if (snowing && enabled && !calm.matches) powder(dt)
  flow(dt); runWaves(dt); moveBall(dt); blow(dt)
  if (state.fast) { drift.age = Math.min(140, drift.age + dt * 8); for (let k = 0; k < 90 * dt; k++) { const i = choose(); settle(drift.x + i, rand(2.7, 6)); if (k % 2) powder(.05) } }
  for (slid = Math.min(.05, slid + dt); slid >= 1 / 61; slid -= 1 / 60) if (awake > 0) { relax(); awake-- }      // it slides at the same pace on every screen
  for (let i = loose.length - 1; i >= 0; i--) {
    const p = loose[i]; p.age += dt; if (p.age < 0) continue; p.vy += p.g * dt; p.vx += (6 - p.vx) * p.drag * dt; p.vy -= p.vy * p.drag * dt * .8; p.x += p.vx * dt; p.y += p.vy * dt
    if (p.m && !p.front && p.vy > 0 && p.x > drift.x + 3 && p.x < drift.x + drift.w - 4 && p.y >= crest(Math.round(p.x - drift.x)) - 1 && p.y - p.vy * dt < drift.y + 4) { lay_(p.x, p.m, p.g > 100 ? 4 : 6); p.age = 99 }
    else if (p.age > p.life && p.m && !p.front) p.life = p.age + .3      // it does not melt in the air
    if (p.age > p.life || p.y > H + 8) { loose[i] = loose[loose.length - 1]; loose.pop() }
  }
  const g = glow + ((state.work ? 1 : 0) - glow) * (1 - Math.exp(-dt / 1.6))
  if (Math.abs(g - glow) > .002) { glow = g; dirty = true }
}
// Asking for every frame makes the whole window commit at the rate of the screen, so by itself the snow asks thirty times a second. A hand in it gets every single one.
let moved = 0, turnNo = 0, hop = 0
const felt = { n: 0, ms: 0, worst: 0, at: 0 }      // how evenly the pictures came while a hand was in the snow, for the diagnostics
const touched = () => ball || performance.now() - mouse.hit < 600
const again = () => { if (touched()) raf = requestAnimationFrame(frame); else { raf = -1; hop = setTimeout(() => { raf = requestAnimationFrame(frame) }, 27) } }
function frame(t) {
  // Thirty steps a second are plenty for snow. Only the hand gets every frame.
  if (gone) { raf = 0; return }
  const c = performance.now(), dt = Math.min(.05, (t - last) / 1000); last = t
  if (box && (c - moved < 1200 || !(++turnNo % 8))) { const found = env.box(box); if (found && found.rect.width >= 60) follow(found) }
  if (touched()) { const gap = c - felt.at; if (felt.at && gap < 1000) { felt.n++; felt.ms += gap; felt.worst = Math.max(felt.worst, gap) } felt.at = c } else felt.at = 0
  step(Math.max(0, dt)); if (dirty || loose.length || wasLoose || ball && !ball.still) paint()
  mainMs += performance.now() - c
  raf = 0; if (!gone && (loose.length || wasLoose || waves.length || ball && !ball.still || gust || awake > 10)) again()
}
const wake = () => { if (raf === -1 && touched() && !gone) { clearTimeout(hop); raf = requestAnimationFrame(frame) } if (!raf && !gone && !calm.matches) { last = performance.now() - 30; raf = requestAnimationFrame(frame) } }
// Snow has moods. Each lasts some minutes and passes slowly into the next; the hour decides, so every window shows the same.
const MOODS = {
  clear:  { fine: .05, mid: .00, big: .00, speed: .55, wind: .8, swing: .6, thick: .00, heap: .35, share: 3 },      // a little glitter from a clear sky
  powder: { fine: .42, mid: .08, big: .00, speed: .85, wind: 1., swing: .8, thick: .08, heap: .8, share: 5 },
  flakes: { fine: .10, mid: .42, big: .95, speed: .66, wind: .6, swing: 1.7, thick: .16, heap: 1.2, share: 5 },      // big, slow, almost no wind
  steady: { fine: .62, mid: .72, big: .28, speed: 1.0, wind: 1., swing: 1., thick: .55, heap: 1.7, share: 4 },
  flurry: { fine: 1.0, mid: .85, big: .12, speed: 1.55, wind: 2.1, swing: .7, thick: .85, heap: 2.0, share: 2 }
}
let mood = Q.get('mood') || 'powder', chosen = Q.get('mood') || env.state?.weather || '', hurryTill = 0
const forecast = () => {
  const slot = Math.floor(Date.now() / 42e4), roll = n => { const v = Math.sin(n * 127.1 + 3.7) * 43758.5453; return v - Math.floor(v) }, names = Object.keys(MOODS), total = names.reduce((s, n) => s + MOODS[n].share, 0)
  const pick = n => { let v = roll(n) * total; for (const name of names) { v -= MOODS[name].share; if (v < 0) return name } return 'powder' }
  const now_ = pick(slot); return now_ !== pick(slot - 1) ? now_ : pick(slot + 7919)
}
const overcast = () => { if (Q.has('cloud')) return {}; const c = heaven().cloud, m = MOODS[chosen || forecast()].thick; return { cloud: m === 0 ? Math.min(c, .22) : Math.max(c, Math.min(.9, .30 + m)) } }
const airNow = () => { mood = chosen || forecast(); return MOODS[mood] }
const tellSky = () => sky?.('set', { dim: !state.talk && !draft ? 1 : state.page ? (state.dark ? .27 : .16) : state.dark ? .40 : .34, fall: snowing && enabled ? (state.page ? .5 : 1) : 0, run: snowing ? 1 : 0, talk: state.talk ? 1 : 0, pace: state.gpu > .85 ? .5 : 1, work: state.work ? 1 : 0, ...heaven(), ...overcast(), air: airNow(), hurry: performance.now() < hurryTill ? 1 : 0, load: state.cpu, lit: Math.min(25, state.subs), fire: state.gpu, steps: state.steps, fox: state.fox, left: sides[0], right: sides[1], floor: H ? 1 - 132 / H : .85, words, pale: state.dark ? 0 : 1, veil: state.veil })
function present() { seen = performance.now(); if (!snowing) { snowing = true; tellSky(); if (drift.n) supply(0, true); env.awake?.(true) } }
let busy = false      // somebody is on his way out there: he may finish before the scene takes its rest
function rest() {
  if (document.hidden) return
  const c = performance.now(), quiet = (c - seen) / 1000
  // Half an hour a year nobody has to touch anything to see it: around midnight on New Year's Eve it stays up, and gets up again if it had dozed off.
  const feast = !calm.matches && heaven().party >= 1; if (feast && !snowing) { snowing = true; tellSky(); if (drift.n) supply(0, true); env.awake?.(true) }
  if (snowing && !feast && !Q.has('awake') && quiet > (focused ? SNOW.lull : SNOW.lullAway) + (busy ? 240 : 0)) { snowing = false; flying = []; tellSky(); save(); env.awake?.(false) }
  if ((devicePixelRatio || 1) !== ratio) size()
  if (!(beat++ % 3)) look()
  if (raf) return
  const dt = Math.min(.6, (c - last) / 1000); last = c
  if (drift.n) supply(dt); step(dt)
  if (dirty && c - lastPaint > 320) { lastPaint = c; paint() }
  mainMs += performance.now() - c
}
const save = () => { if (drift.n) env.store.set('drift', Array.from(drift.h, v => Math.round(v * 10))) }
let ratio = 1
const size = () => { ratio = devicePixelRatio || 1; W = innerWidth; H = innerHeight; dpr = Math.min(2, devicePixelRatio || 1); area.w = -1; look(); tellSky(); sky?.('size', W, H, devicePixelRatio || 1); dirty = true }
on(window, 'resize', size); on(calm, 'change', () => env.lost?.(calm.matches ? 'less motion, please' : 'motion is welcome again', true))
on(window, 'focus', () => { focused = true; present() }); on(window, 'blur', () => { focused = false; seen = performance.now(); release() }); on(window, 'pagehide', save)
on(document, 'visibilitychange', () => {
  sky?.('hold', document.hidden || calm.matches); if (!document.hidden) return present()
  release()
  save(); if (Math.random() < .5) state.fox = Math.random() < (state.gpu > .08 ? .85 : .4) ? 1 : 0; tellSky()      // nobody sees it come or go
})
const timers = [setInterval(rest, 160), setInterval(() => { if (!document.hidden) { dirty = true; tellSky() } }, 30000)]; undo.push(() => timers.forEach(clearInterval), () => (clearTimeout(hop), cancelAnimationFrame(raf)))

const ready = startSky().then(() => { if (gone) return; size(); if (calm.matches || document.hidden) sky('hold', true) })
return {
  state, ready, look, knock, present, tell: tellSky,
  set(next) { Object.assign(state, next); if ('dark' in next || 'hour' in next || 'veil' in next) dirty = true; tellSky(); if ('work' in next) { awake = Math.max(awake, 20); wake() } },
  // a message leaves: the box shakes, the fox looks round, and somebody walks a few steps further towards the door
  sent(x) { const all = room; state.steps = state.steps >= all ? 4 : Math.min(all, state.steps + 4); if (drift.n) knock(x ?? drift.x + drift.w - 26, .7); sky?.('set', { nudge: 1 }); tellSky() },
  snow(on_) { enabled = on_; if (on_) { present(); drift.age = 0 } else drift.h?.fill(0); drift.age = on_ ? 0 : drift.age; look(); tellSky(); dirty = true; wake() },
  clear() { if (!drift.n) return; load = heap = 0; if (!calm.matches) for (let i = 0; i < drift.n; i += 6) if (drift.h[i] > 1) shed(drift.x + i, crest(i), 5, 0, 0); drift.h.fill(0); drift.age = 0; dirty = true; save(); wake() },
  weather(name) { chosen = name in MOODS ? name : ''; hurryTill = performance.now() + 9000; present(); tellSky(); return chosen },
  sky: (...a) => sky?.(...a),
  cost() { sky?.('report'); const s = { ...skyCost, painted, mainMs, worker: !!worker, box: [drift.x, drift.y, drift.w, drift.n], loose: loose.length, ball: ball?.held, snowing, hand: felt.n ? { pictures: Math.round(felt.n / felt.ms * 1000), longest: Math.round(felt.worst) } : null }; return s },
  sum: () => Array.from(drift.h || []).reduce((a, b) => a + b, 0) + loose.reduce((a, p) => a + (p.front ? 0 : p.m || 0), 0) + load,      // what lies and what is still in the air
  stop() { if (gone) return; save(); gone = true; hold(false); for (const f of undo.reverse()) f(); if (worker) worker.terminate(); else sky?.('end'); back?.remove() }
}
}
