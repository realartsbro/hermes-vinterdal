/**
 * Vinterdal: a small house on a frozen lake, behind Hermes Desktop.
 *
 * One theme, light and dark. The hour, the sun and the moon are those of your
 * own desk (the time zone says roughly where it stands, nothing else is asked).
 * What moves in the picture is what Hermes and the machine it runs on are doing:
 *   - each bulb on the cord is a subagent at work, up to twenty-five of them;
 *   - the aurora follows the processor, the fire by the lake the graphics card;
 *   - the windows brighten while Hermes answers, and each message you send
 *     leaves a few more footprints on the way to the door.
 * Snow settles on the message box. Brush it, or press and hold for a snowball.
 *
 * The whole picture is drawn by code, cell by cell, on a small raster and then
 * enlarged by a whole number: tones and materials are stored, never colours, so
 * one drawing serves every hour of the day. No image model, and nobody is asked
 * for anything but the Hermes it runs in. The scene lives in a worker; the page
 * only looks after the snow on the message box.
 *
 * Like Snowdrift, whose idea of a drift on the message box started all this, it
 * leans on app markup in two ways that are not SDK API: the CSS clears the
 * app's surfaces, and the script finds the message box by its data-slot. The
 * clearing rules follow Adolanium/hermes-snowdrift (its notice is below). Processor and
 * graphics card come from the two status routes Hermes itself reads. If one of
 * these is renamed, that piece stays quiet and everything else carries on.
 *
 * Vinterdal: Copyright (c) 2026 Arts Bro, under the MIT License below.
 *
 * ── hermes-snowdrift ──
 * MIT License
 *
 * Copyright (c) 2026 Adolanium
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import { host, PALETTE_AREA, THEMES_AREA } from '@hermes/plugin-sdk'

const NAME = 'vinterdal'
const VERSION = '@@VERSION@@'

/* ═════════════════════════ the scene (runs in a worker) ═════════════════════════ */
@@SKY@@

/* ═════════════════════════ the page ═════════════════════════ */
@@STAGE@@

/* ═════════════════════════ Hermes ═════════════════════════ */
const T = `:root:is([data-hermes-theme="${NAME}"], [data-hermes-theme^="${NAME}-accent-"])`
const mine = name => name === NAME || name.startsWith(`${NAME}-accent-`)
const root = document.documentElement
const SURFACE = '[data-slot="composer-surface"]', DOCK = '[data-slot="composer-dock"]', TRAY = '[data-slot="composer-status-stack"] > div', FIELD = '[data-slot="composer-rich-input"]'
const BARE = '[data-slot="aui_intro"], [data-chat-empty-host]', SAID = '[data-slot="aui_turn-pair"], [data-slot="aui_message-group"], [data-slot="aui_user-message-root"], [data-slot="aui_assistant-message-root"], [data-slot="aui_system-message-root"]'

// The snow lies on the message box, or on the tray of tasks when one is open above it.
function ledge(el) {
  const rect = el.getBoundingClientRect(), tray = el.closest(DOCK)?.querySelector(TRAY), over = tray?.getBoundingClientRect()
  const top = over && over.height > 6 && over.width > 120 && Math.abs(over.bottom - rect.top) < 14 ? tray : el
  return { el, rect: top === el ? rect : over, radius: Math.max(4, parseFloat(getComputedStyle(top).borderTopLeftRadius) || 0) }
}
function box(known) {
  if (known) return known.isConnected ? ledge(known) : null
  if (root.hasAttribute('data-route-covered')) return null
  const typing = document.activeElement?.closest?.(SURFACE); if (typing && typing.getBoundingClientRect().width > 119) return ledge(typing)      // two chats side by side: the one you write in
  let best = null, wide = 119
  for (const el of document.querySelectorAll(SURFACE)) {
    const r = el.getBoundingClientRect(); if (r.width <= wide || r.height < 20 || r.bottom < 0 || r.top > innerHeight) continue
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    if (top && (el.contains(top) || top.contains(el))) { best = el; wide = r.width }
  }
  return best && ledge(best)
}
let lastSides = [0, 0]
function sides() {
  const r = document.querySelector('[data-composer-target="main"]')?.getBoundingClientRect()
  if (r && r.width > 200) lastSides = [Math.max(0, r.left / innerWidth), Math.max(0, 1 - r.right / innerWidth)].map(v => Math.round(v * 1000) / 1000)
  return lastSides
}
// Is there a conversation to read? A chat without a message is empty, whether Hermes greets in it or not. While an old one is still loading the light stays as it was.
let talking = true, unsure = 0
const seenAt = el => el.offsetWidth > 119 && el.checkVisibility({ visibilityProperty: true })
function talk() {
  if (root.hasAttribute('data-route-covered')) return true
  const all = [...document.querySelectorAll('[data-chat-surface]')].filter(seenAt); let open = 0
  if (!all.length || all.some(e => e.querySelector(SAID))) { unsure = 0; return talking = true }
  for (const e of all) if (e.dataset.chatLanding !== 'true' && (e.hasAttribute('data-chat-empty-owned') || !e.querySelector(BARE))) open++
  if (!open) { unsure = 0; return talking = false }
  unsure ||= performance.now(); if (performance.now() - unsure > (/^#?\/?$/.test(location.hash) ? 200 : 1500) && all.every(e => e.querySelector(SURFACE) && !e.hasAttribute('data-chat-empty-owned') && !e.querySelector('[role="status"] [role="presentation"]'))) talking = false
  return talking
}
const draft = () => [...document.querySelectorAll(FIELD)].some(e => /[^\s\u200b\ufeff]/.test(e.textContent) && seenAt(e))
// where the greeting of an empty chat stands
function words() {
  raise()
  const all = [...document.querySelectorAll('[data-chat-landing="true"] [data-slot="composer-dock"] :is(h1, h2, p)')].slice(0, 2).map(e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect() }).filter(r => r.width > 20)
  if (!all.length) return null
  const x = Math.min(...all.map(r => r.left)), y = Math.min(...all.map(r => r.top)); return [x, y, Math.max(...all.map(r => r.right)) - x, Math.max(...all.map(r => r.bottom)) - y].map(Math.round)
}
// In an empty chat the greeting and the box move up a little, so the chimney can smoke below them.
let roof = 0, raised = 0
function raise() {
  const r = document.querySelector('[data-chat-landing="true"] [data-slot="composer-dock"]')?.getBoundingClientRect(); if (!r || !roof) return
  const foot = r.top + r.height / 2 + raised + 27, next = Math.round(Math.max(0, Math.min(foot + 12 - roof, innerHeight * .13)))
  if (Math.abs(next - raised) > 3) { raised = next; root.style.setProperty('--winter-raise', `${next}px`) }
}
function caret(field) {
  const s = getSelection()
  if (s?.rangeCount && field.contains(s.anchorNode)) { const r = s.getRangeAt(0).cloneRange(); r.collapse(false); const q = r.getClientRects()[0]; if (q) return q.left }
  return field.getBoundingClientRect().left + 20
}
// The app's own ground colour as numbers, whatever notation it is written in.
function ground() {
  const probe = document.createElement('i'); probe.style.cssText = 'position:absolute;visibility:hidden;color:var(--ui-bg-chrome)'; document.body.append(probe)
  const colour = getComputedStyle(probe).color; probe.remove(); const g = new OffscreenCanvas(1, 1).getContext('2d'); g.fillStyle = colour; g.fillRect(0, 0, 1, 1)
  return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(v => v / 255)
}

function weather(ctx) {
  let stage = null, frame = 0, journal = [], awake = true, pollAt = 0, asked = 0, day = 0
  const seen = { cpu: .1, gpu: 0, subs: 0, work: false }
  const jot = text => { journal.push(`${(performance.now() / 1000).toFixed(1)}s ${text}`); if (journal.length > 60) journal.splice(20, 1) }
  const dark = () => root.classList.contains('dark')

  /* ── what Hermes is doing ── */
  const within = (job, ms) => Promise.race([job, new Promise((_, no) => ctx.setTimeout(() => no(Error('late')), ms))])
  const read = async path => { try { return await within(window.hermesDesktop?.api?.({ path, passive: true }), 8000) } catch { return null } }
  const live = () => stage && !document.hidden
  // One question at a time. What happens meanwhile is asked once more afterwards, so an old answer never wins.
  let asking = false, again = false, missed = 0
  const count = async () => {
    if (!live()) return; if (asking) { again = true; return }
    asking = true; const job = Promise.resolve().then(() => host.request('delegation.status', {})), over = job.catch(() => {})
    try { const r = await within(job, 8000); if (!Array.isArray(r?.active)) throw Error('no list'); missed = 0; say({ subs: r.active.length }) } catch { if (++missed > 2) say({ subs: 0 }) }
    await within(over, 60000).catch(() => {})                                         // a slow answer is waited for, not asked again beside it
    asking = false; if (again) { again = false; count() }
  }
  const say = next => { const news = Object.keys(next).filter(k => seen[k] !== next[k]); if (!news.length) return; Object.assign(seen, next); stage?.set(Object.fromEntries(news.map(k => [k, seen[k]]))) }
  const poll = async () => {
    if (!live() || asked) return
    const n = performance.now(); if (n < pollAt) return
    pollAt = n + (awake ? 6000 : 20000); asked = 1; count()
    const [cpu, gpu] = await Promise.all([read('/api/system/stats'), read('/api/local-models/hardware')]); asked = 0
    const part = (v, or) => v != null && +v >= 0 ? Math.min(1, v / 100) : or; say({ cpu: part(cpu?.cpu_percent, .1), gpu: part(gpu?.gpu_util_percent, 0) })
  }
  ctx.setInterval(poll, 1500)
  let soon = null; const recount = () => { soon?.(); soon = ctx.setTimeout(count, 300) }
  for (const type of ['subagent.spawn_requested', 'subagent.start', 'subagent.complete']) ctx.onEvent(type, recount)

  // A message of your own: Enter or the button in a message box, and then the chat in front starts to wait. One of each.
  let pressed = 0
  ctx.addEventListener(window, 'keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target instanceof Element && e.target.closest(SURFACE)) pressed = performance.now() }, true)
  ctx.addEventListener(window, 'pointerdown', e => { if (e.target instanceof Element && e.button === 0 && e.target.closest('.portal-composer-send, .composer-send-label, [data-slot="composer-root"] button[type="submit"]')) pressed = performance.now() }, true)
  let waiting = Boolean(host.state.awaitingResponse?.get?.())
  if (host.state.awaitingResponse) ctx.onDispose(host.state.awaitingResponse.subscribe(on => { const fresh = on && !waiting; waiting = Boolean(on); if (fresh && pressed && performance.now() - pressed < 4000) { pressed = 0; stage?.sent() } }))
  ctx.onDispose(host.state.busyBySession.subscribe(map => { say({ work: Object.values(map).some(Boolean) }); const busy = seen.work && !!stage; if (busy !== root.hasAttribute('data-winter-busy')) { root.setAttribute('data-winter-turn', ''); clearTimeout(turn); turn = setTimeout(() => root.removeAttribute('data-winter-turn'), 1400) } root.toggleAttribute('data-winter-busy', busy) }))

  /* ── on stage while the theme is on, and only then ── */
  let tries = [], later = null, mended = false      // mended: it stood here a moment ago
  const start = () => {
    jot('start')
    try {
      const mine_ = winterStage({
        sky: winterSky(), module: String(winterSky), art: ART, layer: 45, again: mended, box, sides, words, caret, talk, draft, page: () => root.hasAttribute('data-route-covered'),
        store: { get: k => ctx.storage.get(k, null), set: (k, v) => ctx.storage.set(k, v) }, log: jot, awake: on => { awake = on; pollAt = 0 }, lost: (why, wish) => { jot(why); if (stage === mine_) restart(wish) }, heard: m => { if (m.stands) jot('the scene stands'); if (m.roof) { roof = m.roof; raise() } },
        state: { ...seen, dark: dark(), veil: ground(), snow: ctx.storage.get('snow', true) !== false }
      })
      stage = mine_
      root.toggleAttribute('data-winter-busy', seen.work)
      mended = false
      mine_.ready.then(() => { if (stage !== mine_) return; jot(`up, ${mine_.cost().worker ? 'in a worker' : 'in the page'}`); pollAt = 0; poll() }, e => { if (stage === mine_) { jot(String(e)); stop(); off = true } })
    } catch (e) { jot(String(e)); stage = null; off = true }      // no WebGL here: the colours stay, the lake does not come
  }
  let turn = 0
  const stop = () => { later?.(); later = null; clearInterval(day); stage?.stop(); stage = null; raised = 0; root.style.removeProperty('--winter-raise'); root.removeAttribute('data-winter-busy'); clearTimeout(turn); root.removeAttribute('data-winter-turn') }
  // Put it all up again: as often as somebody changes a setting, but not for ever when the graphics driver keeps failing.
  const restart = wish => { const n = performance.now(); tries = tries.filter(v => n - v < 3e5); stop(); mended = true; if (wish || tries.length < 4) { if (!wish) tries.push(n); later = ctx.setTimeout(() => { later = null; sync() }, 600) } else off = true }
  let off = false
  const sync = () => {
    frame = 0; const on = mine(root.dataset.hermesTheme ?? ''); if (!on) off = mended = false
    if (on && !stage && !off && !later) start(); else if (!on && (stage || later)) stop(); else if (stage && stage.state.dark !== dark()) stage.set({ dark: dark(), veil: ground() })
  }
  const observer = new MutationObserver(() => { frame ||= requestAnimationFrame(sync) })
  observer.observe(root, { attributes: true, attributeFilter: ['data-hermes-theme', 'class'] }); sync()
  ctx.onDispose(() => { observer.disconnect(); cancelAnimationFrame(frame); stop() })

  return {
    snow(on) { ctx.storage.set('snow', on); stage?.snow(on) },
    // A whole day in a minute, starting now and ending now.
    day() {
      if (!stage) return; clearInterval(day); const t0 = performance.now(), d = new Date(), h = d.getHours() + d.getMinutes() / 60
      day = setInterval(() => { const u = (performance.now() - t0) / 60000; if (!stage || u >= 1) { clearInterval(day); return stage?.set({ hour: null }) } stage.present(); stage.set({ hour: (h + 24 * u) % 24 }) }, 125)
    },
    clear: () => stage?.clear(),
    weather: name => { seen.weather = name; stage?.weather(name) },
    report: () => [`Vinterdal ${VERSION}`, navigator.userAgent, `theme "${root.dataset.hermesTheme ?? ''}", shell "${root.dataset.shell ?? ''}", ${innerWidth}x${innerHeight} @${devicePixelRatio}`, JSON.stringify(seen), JSON.stringify(stage?.cost() ?? null), ...journal].join('\n')
  }
}

/* ── the look: night blue, warm paper white, and the gold of the lamp by the door ── */
const CSS = `
${T} {
  --winter-veil: 80%;
  background-color: var(--ui-bg-chrome) !important;
  --ui-chat-surface-background: transparent;
  --ui-sidebar-surface-background: transparent;
  --ui-editor-surface-background: transparent;
  --ui-terminal-surface-background: var(--ui-bg-chrome);
  --ui-selection-background: #5a4526;
}
/* by day the ground is paler than white paper: the faint inks go a step darker, code stands on paper of its own, and marked words on lamplight */
${T}:not(.dark) {
  --winter-veil: 86%;
  --ui-selection-background: #efcf96;
  --portal-text-tertiary: color-mix(in srgb, var(--ui-base) 76%, transparent) !important;
  --portal-text-quaternary: color-mix(in srgb, var(--ui-base) 71%, transparent) !important;
}
${T}:not(.dark) :is([data-slot='code-card'], [data-slot='file-diff-panel'], .preview-source-code) { background-color: #f8fafc !important; }
${T} body { background: transparent !important; }
/* the paper the scene is painted on: Hermes keeps its window clear for its glass, and before the picture stands one would look into a black hole */
${T} body::before { content: ''; position: fixed; inset: 0; z-index: -2; background: var(--ui-bg-chrome); pointer-events: none; }
${T} [data-contrib-shell], ${T} [data-slot='sidebar-wrapper'] { background-color: transparent !important; }
/* what covers its own neighbours stays filled, or text shows through text */
${T} [data-glass-opaque], ${T} [data-glass-raised] {
  --ui-chat-surface-background: var(--ui-bg-chrome);
  --ui-editor-surface-background: var(--ui-bg-chrome);
  --ui-sidebar-surface-background: var(--ui-bg-sidebar);
}
${T}[data-shell='portal'] {
  --portal-surface-canvas: transparent !important;
  --portal-surface-stage: var(--ui-bg-chrome) !important;
  --ui-chat-surface-background: transparent !important;
  --ui-editor-surface-background: transparent !important;
  --artwork-paint: linear-gradient(transparent) !important;
  --portal-surface-stage-veil: transparent !important;
  --portal-surface-stage-veil-conversation: transparent !important;
  --artwork-panel-noise: linear-gradient(transparent) !important;
  --artwork-stage-noise: linear-gradient(transparent) !important;
  --portal-sidebar-panel-background: color-mix(in srgb, var(--ui-bg-chrome) var(--winter-veil), transparent) !important;
}
/* The shell's own accent becomes the lamp by the door. An accent picked in Settings renames the theme, and then that one counts. */
:root[data-hermes-theme="${NAME}"] { --portal-raw-accent: #9a5a1c !important; --portal-raw-accent-ink-light: #87490f !important; --portal-raw-accent-on: #fffaf2 !important; }
:root[data-hermes-theme="${NAME}"].dark { --portal-raw-accent: #e6b06a !important; --portal-raw-accent-ink-dark: #f3c587 !important; --portal-raw-accent-on: #1f1304 !important; }
@media (max-width: 639.98px) { ${T}[data-shell='portal'][data-portal-sheet] { --portal-surface-canvas: var(--ui-bg-chrome) !important; } }
/* The frame. Hermes seats one round-cornered card a little above a plain field: the rail to its left, a strip above, beside and below it. The scene is
   cut to the inside of the card's own hairline, so neither the field nor that line lets it through, and the card keeps the shadow and the bright upper edge
   Hermes gives it. */
@media (min-width: 640px) {
  ${T}[data-shell='portal'] .winter-scene {
    clip-path: inset(calc(var(--portal-workspace-inset-top, 6px) + 1px) calc(var(--portal-workspace-inset-end, 6px) + 1px) calc(var(--portal-workspace-inset-bottom, 6px) + 1px) calc(var(--global-nav-width, 0px) + 1px) round calc(var(--portal-radius-frame, 15px) - 1px));
  }
}
${T} [data-slot="statusbar"] { background-color: var(--ui-bg-chrome) !important; }
/* The strip with the tabs and the window buttons is held back a little against the scene below it, at every hour and also over an empty chat. Hermes leaves it clear. */
${T} { --winter-strip: rgb(3 5 12 / .42); }
${T}:not(.dark) { --winter-strip: rgb(238 243 248 / .36); }
${T} [data-tree-group]:not([data-zone-page], [data-zone-pane='sessions'], [data-zone-pane='files'], [data-zone-pane='review'], [data-zone-pane^='preview-tile']) > [data-panel-header] { background-color: var(--winter-strip) !important; }
${T} [data-slot="sidebar"] { background-color: color-mix(in srgb, var(--ui-bg-chrome) var(--winter-veil), transparent) !important; }

@container chat-stage (min-height: 34rem) {
  ${T} [data-chat-landing='true']:where(:not([data-chat-empty-owned])) [data-slot='composer-dock'][data-redesigned-composer]:not([data-popped-out]) { top: calc(50% - .9375rem - var(--winter-raise, 0px)); }
}

/* words that stand straight on the scene carry a little of the ground with them */
${T} [data-chat-landing="true"] :is(h1, h2, p), ${T} [data-slot="aui_intro"] { text-shadow: 0 0 1px var(--ui-bg-chrome), 0 0 3px var(--ui-bg-chrome), 0 1px 9px var(--ui-bg-chrome), 0 2px 22px var(--ui-bg-chrome); }
${T} [data-chat-landing="true"] .discovery-landing-greeting { translate: 0 -8px; }
${T} [data-chat-landing="true"] p { color: color-mix(in srgb, var(--theme-foreground) 90%, var(--theme-midground)); }

/* your own messages stand on a pane of their own; the transparency chosen in Settings still counts */
${T}[data-shell='portal'] .composer-human-message { background-color: color-mix(in srgb, color-mix(in srgb, var(--ui-chat-bubble-background) 86%, transparent) var(--user-bubble-keep, 100%), transparent); }

/* a question from Hermes has to be read before it is answered: it gets the same quiet pane as the message box */
${T} [data-slot='card-stack-surface']:has([data-slot='tool-approval-card']) { background-color: color-mix(in srgb, var(--ui-bg-editor) 90%, transparent) !important; }
/* the message box: a dark pane, warm while Hermes is at work */
${T} ${SURFACE} {
  --composer-fill: color-mix(in srgb, var(--ui-bg-editor) 88%, transparent) !important;
  border-color: color-mix(in srgb, var(--theme-midground) 22%, transparent) !important;
}
/* the slow change belongs to work beginning and ending alone. Left on, every passing pointer would run it at the rate of the screen */
${T}[data-winter-turn] ${SURFACE} { transition: border-color 1.2s, box-shadow 1.2s; }
${T}[data-winter-busy] ${SURFACE} {
  border-color: color-mix(in srgb, #ffc482 46%, transparent) !important;
  box-shadow: 0 0 34px rgb(255 170 90 / .11), inset 0 1px 14px rgb(255 180 105 / .10);
}
@media (prefers-reduced-motion: reduce) { ${T}[data-winter-turn] ${SURFACE} { transition: none; } }
`

const THEME = {
  name: NAME,
  label: 'Vinterdal',
  description: 'A house on a frozen lake, at your own hour. Lamps are subagents, the northern lights the processor, the fire the graphics card.',
  colors: {
    background: '#e7edf3', foreground: '#1b2535', card: '#f3f6f9', cardForeground: '#1b2535', muted: '#d9e1ea', mutedForeground: '#4f5c71',
    popover: '#f7f9fb', popoverForeground: '#1b2535', primary: '#8a4d12', primaryForeground: '#fffaf2', secondary: '#d9e1ea', secondaryForeground: '#1b2535',
    accent: '#f0e2d0', accentForeground: '#3a2208', border: '#c4cfdb', input: '#b4c1d0', ring: '#a8641f', midground: '#8a4d12', midgroundForeground: '#fffaf2',
    composerRing: '#a8641f', destructive: '#b3322f', destructiveForeground: '#ffffff', sidebarBackground: '#e1e8ef', sidebarBorder: '#c8d2dd', userBubble: '#dbe3ec', userBubbleBorder: '#c4cfdb'
  },
  darkColors: {
    background: '#0a1020', foreground: '#ece8df', card: '#111a2e', cardForeground: '#ece8df', muted: '#172138', mutedForeground: '#9aa6bd',
    popover: '#121b30', popoverForeground: '#ece8df', primary: '#f3c587', primaryForeground: '#1f1304', secondary: '#172138', secondaryForeground: '#ece8df',
    accent: '#22304d', accentForeground: '#f6ead6', border: '#223050', input: '#2c3c5f', ring: '#f3c587', midground: '#f3c587', midgroundForeground: '#1f1304',
    composerRing: '#f3c587', destructive: '#ff8f84', destructiveForeground: '#1d0706', sidebarBackground: '#0a1020', sidebarBorder: '#1b2742', userBubble: '#1a2641', userBubbleBorder: '#2b3a5c'
  },
  terminal: {
    foreground: '#1b2535', cursor: '#8a4d12', selectionBackground: '#a8641f33', black: '#1b2535', red: '#b3322f', green: '#2d6e45', yellow: '#8a5a00', blue: '#2a5f9e', magenta: '#7c4697', cyan: '#1a6f7a', white: '#69768a',
    brightBlack: '#4f5c71', brightRed: '#c9443f', brightGreen: '#38824f', brightYellow: '#9c6a10', brightBlue: '#3874b8', brightMagenta: '#9159ad', brightCyan: '#26838f', brightWhite: '#1b2535'
  },
  darkTerminal: {
    foreground: '#ece8df', cursor: '#f3c587', selectionBackground: '#f3c58738', black: '#0a1020', red: '#ff8f84', green: '#93cfa0', yellow: '#f3c587', blue: '#8fb8ee', magenta: '#c9a9e6', cyan: '#8ed3d6', white: '#c9cfda',
    brightBlack: '#65728c', brightRed: '#ffb0a6', brightGreen: '#b4e2bb', brightYellow: '#fadcae', brightBlue: '#b3d0f7', brightMagenta: '#dcc5f2', brightCyan: '#b3e6e6', brightWhite: '#ffffff'
  },
  customCSS: CSS
}

export default {
  id: NAME,
  name: 'Vinterdal',
  register(ctx) {
    ctx.register({ id: NAME, area: THEMES_AREA, data: THEME })
    let snow = ctx.storage.get('snow', true) !== false
    const w = weather(ctx), command = (id, label, keywords, run, more) => ctx.register({ id, area: PALETTE_AREA, data: { id: `${NAME}.${id}`, label: `Vinterdal: ${label}`, keywords: ['vinterdal', 'winter', 'snow', ...keywords], run, ...more } })
    command('snow', 'Toggle snowfall', ['snowfall', 'flakes', 'drift'], () => { snow = !snow; w.snow(snow) }, { detail: () => (snow ? 'On' : 'Off'), detailVariant: 'state' })
    const SKIES = ['', 'clear', 'powder', 'flakes', 'steady', 'flurry'], SAID = ['Automatic', 'Clear', 'Powder', 'Big slow flakes', 'Steady snow', 'Flurry']; let sky = 0
    command('weather', 'Change the weather', ['snowfall', 'flakes', 'flurry', 'blizzard', 'powder', 'clear', 'storm'], () => { sky = (sky + 1) % SKIES.length; w.weather(SKIES[sky]); host.notify({ kind: 'info', title: 'Vinterdal', message: `Weather: ${SAID[sky]}` }) }, { detail: () => SAID[sky], detailVariant: 'state' })
    command('day', 'Watch a day go by', ['time', 'hour', 'sun', 'moon', 'timelapse'], () => w.day())
    command('clear', 'Shake the snow off the message box', ['clear', 'clean', 'drift'], () => w.clear())
    command('legend', 'What the lights mean', ['help', 'legend', 'meaning', 'lights'], () => host.notify({ kind: 'info', title: 'Vinterdal', message: 'Each lamp on the cord: a subagent at work. Northern lights: the processor. Fire: the graphics card. Bright windows: Hermes is answering. Footprints: your messages.' }))
    command('report', 'Copy diagnostics', ['debug', 'diagnostics'], () => { const text = w.report(); console.info(text); navigator.clipboard.writeText(text).then(() => host.notify({ kind: 'success', title: 'Vinterdal', message: 'Diagnostics copied.' }), () => host.notify({ kind: 'warning', title: 'Vinterdal', message: 'The clipboard could not be reached. The text is in the console.' })) })
  }
}
