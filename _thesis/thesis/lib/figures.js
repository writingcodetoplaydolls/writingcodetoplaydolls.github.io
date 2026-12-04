// Figures in the text.
//
// A chapter's markdown asks for a figure with a directive; the build turns that
// into a <figure> carrying everything needed to run it, and this module finds
// them and runs them. Four kinds:
//
//   sketch   a module from src/sketches, run inline through lib/embed.js, so it
//            shares the page's grid, its own lil-gui and its own XR button
//   embed    a page that is already finished and published on its own (the
//            Bouquet, the comps graph, a p5 sketch): an iframe, lazily loaded
//   video    a video element with the page's controls
//   image    a still, for the figure that is only a picture
//
// Nothing runs until the reader is near it, nothing keeps running once they
// have scrolled past, and only a few WebGL contexts are alive at a time
// (browsers allow about eight; past that the oldest is silently killed, which
// looks like a bug). The figure furthest from the reader is given up first and
// falls back to its poster, which is also what print and a browser with no
// WebGL show.

import { createEmbed, createXRButton, hasWebGL } from './embed.js'

// Live WebGL contexts for figures at once. The room behind the pages
// (lib/world.js) holds one of its own for as long as the document is open, and
// a browser gives out about eight before it starts killing them silently.
const MAX_LIVE = 3
const NEAR = '400px'               // start a figure this far before it reaches the viewport
const registry = []                // every figure on the page, in document order
let queue = Promise.resolve()      // figures boot one at a time
let ioRoot = null                  // the element figures are watched inside, if not the window
let nearIO = null, screenIO = null
let notify = null                  // called when a figure starts or stops, so the holes are re-cut

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
const saveData = !!navigator.connection?.saveData
const isDev = () => document.body.dataset.mode === 'dev'

/** Start every figure on the page. Called once, by the chapter page. */
export function mountFigures(root = document, { onChange } = {}) {
  notify = onChange ?? null
  for (const el of root.querySelectorAll('figure[data-fig]')) register(el)
  observe()
  window.__figures = registry        // a handle in DevTools, as the sketches have

  // A figure linked to directly should come up without waiting for a scroll.
  if (location.hash) {
    const target = registry.find(f => '#' + f.el.id === location.hash)
    if (target) boot(target)
  }
  return registry
}

function register(el) {
  const stage = el.querySelector('.fig-stage')
  if (!stage) return
  // A window is an opening and nothing else: no bar, no boot, no budget. The
  // hole in the page is cut by lib/windows.js, which reads the DOM directly.
  if (el.dataset.fig === 'window') return
  const fig = {
    el, stage,
    id: el.id,
    kind: el.dataset.fig,
    module: el.dataset.module || '',
    src: el.dataset.src || '',
    title: el.dataset.title || 'Figure',
    weight: el.dataset.weight || '',
    does: asList(el.dataset.does),
    fullpage: el.dataset.fullpage || '',
    params: el.dataset.params ? safeJson(el.dataset.params) : {},
    // autoplay=always starts the figure whatever the reader's machine asks
    // for. It is the author's call, figure by figure, and it stays within AA:
    // WCAG 2.2.2 wants moving content to be stoppable, which the figure's own
    // pause is. Waiting for a click under reduced motion is a courtesy beyond
    // that, and a sketch that is the argument rather than decoration loses
    // more by sitting still than it gains by waiting.
    autoplay: el.dataset.autoplay === 'always'
      || (el.dataset.autoplay !== 'false' && !reducedMotion && !saveData),
    poster: stage.querySelector('.fig-poster'),
    hintEl: null, doesPanel: null, embed: null, iframe: null,
    seenAt: 0, booted: false,
    // The reader has pressed pause on this one. Held is not the same as paused:
    // a figure pauses itself whenever it scrolls off screen and starts again on
    // the way back, and that must not undo a reader who asked it to stop.
    held: false, stillBtn: null,
  }
  registry.push(fig)

  if (fig.kind === 'sketch' && !hasWebGL()) {
    stage.classList.add('no-webgl')
    return                                   // poster and the fallback line stand in
  }
  if (fig.kind === 'sketch' || fig.kind === 'embed') chrome(fig)
}

function safeJson(s) {
  try { return JSON.parse(s) } catch { return {} }
}

function asList(s) {
  const v = safeJson(s || '[]')
  return Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()) : []
}

/* ---- the bar across the top of a figure, and the start plate -------------
 *
 * The bar says what the figure is: its title, what it is doing, and what it
 * answers to. The controls are not in it. They sit in a cluster at the bottom
 * right of the opening, because that is where every opening in the document
 * keeps them -- the figure window behind the pages is built from the same two
 * class names (.win-tools and .win-btn, in lib/thesis.css), so a reader learns
 * one corner and one set of icons rather than one of each per kind of figure.
 * Before this the figure's controls were along the top and hers were along the
 * centre of the foot, and nothing was where anything else was. */
function chrome(fig) {
  const bar = document.createElement('div')
  bar.className = 'fig-bar'
  bar.innerHTML = `<span class="fig-title"></span><span class="fig-hint"></span><span class="spacer"></span>`
  bar.querySelector('.fig-title').textContent = fig.title
  fig.hintEl = bar.querySelector('.fig-hint')
  if (fig.does.length) bar.insertBefore(doesRow(fig.does), fig.hintEl)
  fig.doesPanel = fig.does.length ? doesPanel(fig.does) : null

  // The one control that is a word rather than a picture, and the one that is
  // not about this frame: it hands the figure to a headset. It stays in the
  // bar, where a word belongs, and it is only built at all on a machine that
  // has XR to go to.
  if (fig.kind === 'sketch') {
    createXRButton(() => fig.embed?.renderer).then(btn => btn && bar.appendChild(btn))
  }
  fig.stage.appendChild(bar)
  if (fig.doesPanel) fig.stage.appendChild(fig.doesPanel)
  fig.stage.appendChild(tools(fig))
  keysFollowThePointer(fig)

  if (!fig.autoplay) {
    const plate = document.createElement('button')
    plate.type = 'button'
    plate.className = 'fig-start'
    plate.innerHTML = `<span class="play">&#9654;</span><span class="what"></span><span class="weight"></span>`
    plate.querySelector('.what').textContent = fig.title
    plate.querySelector('.weight').textContent = fig.weight
      ? fig.weight
      : reducedMotion ? 'starts on a click (you asked for less motion)' : 'starts on a click'
    plate.addEventListener('click', () => { plate.hidden = true; boot(fig, true) })
    fig.stage.appendChild(plate)
    fig.plate = plate
  }
}

/* ---- the keys go where the pointer is ------------------------------------
 * A sketch that answers to a key — B clears the trails, R draws a new form,
 * 0 goes back to the start — was answering to nothing at all until the reader
 * clicked it first. The mouse reaches a figure by being over it; the keyboard
 * reaches whatever holds focus, and that is the page. So a reader hovered a
 * figure, pressed the key it answers to, and nothing happened, with nothing on
 * the page to say why.
 *
 * The pointer is the thing the reader is already pointing with, so the keys
 * follow it: over the opening, the figure has them; off it, the page has them
 * back. The book already steps out of the way of its own arrow keys while the
 * pointer is over a figure (see onKey in lib/book.js), so this makes the two
 * halves of that agree rather than introducing a new rule.
 *
 * Never over something being typed in or dragged: a slider in the tuning panel
 * holds focus while it is being nudged with the arrow keys, and a figure
 * stealing that mid-nudge would be worse than the problem.
 */
const TYPING = 'input, textarea, select, [contenteditable]'

function keysFollowThePointer(fig) {
  const held = () => document.activeElement?.closest?.(TYPING)
  const inner = () => fig.stage.querySelector('iframe, canvas')

  fig.stage.addEventListener('pointerenter', () => {
    if (held()) return
    const el = inner()
    if (!el) return
    // a canvas takes focus only if it is allowed to; an iframe always can
    if (el.tagName === 'CANVAS' && !el.hasAttribute('tabindex')) el.tabIndex = -1
    if (document.activeElement !== el) el.focus({ preventScroll: true })
  })

  fig.stage.addEventListener('pointerleave', () => {
    const el = document.activeElement
    if (!el || !fig.stage.contains(el)) return
    // only what this gave it: a reader who clicked into the figure keeps it
    if (el.dataset?.clicked) return
    el.blur()
  })

  // A click is the reader saying they mean it, and the figure keeps the keys
  // until they click somewhere else.
  fig.stage.addEventListener('pointerdown', () => {
    const el = inner()
    if (el) el.dataset.clicked = '1'
  })
}

/* ---- the controls, at the bottom right of the opening --------------------
 * Three of them, and they are the three a reader asks of anything that moves:
 * hold it still, fill the screen with it, keep a picture of it. Out of sight
 * until the pointer is over the opening or something in the cluster takes
 * focus -- the icons are over the work, and a figure is crossed by a pointer
 * on its way elsewhere all day.
 *
 * An embed is somebody else's finished page in an iframe. There is no loop in
 * this document to stop and no canvas in this document to read, so it is
 * offered neither: a pause that did nothing would be worse than no pause. */
function tools(fig) {
  const row = document.createElement('div')
  row.className = 'win-tools'
  const sketch = fig.kind === 'sketch'

  if (sketch) row.appendChild(stillButton(fig))
  if (document.fullscreenEnabled) {
    row.appendChild(button('fill the screen', () => toggleFullscreen(fig.stage),
      'fill the screen with this figure', 'expand'))
  }
  if (sketch) {
    row.appendChild(button('save frame', ev => saveShot(fig, ev.currentTarget),
      isDev() ? 'save a still for print and for the fallback' : 'save what is in this window as a PNG',
      'camera'))
  }
  if (fig.fullpage) {
    const a = document.createElement('a')
    a.href = fig.fullpage
    a.target = '_blank'
    a.rel = 'noopener'
    a.innerHTML = icon('page')
    const name = document.createElement('span')
    name.className = 'fig-btn-label'
    name.textContent = 'own page'
    a.appendChild(name)
    a.title = 'open this figure on its own page'
    row.appendChild(a)
  }
  for (const b of row.children) b.classList.add('win-btn')
  return row
}

/** The reader's own pause, which outlasts a scroll. */
function stillButton(fig) {
  fig.stillBtn = button('hold this figure still', () => setFigStill(fig, !fig.held), '', 'pause')
  paintFigStill(fig)
  return fig.stillBtn
}

function setFigStill(fig, on) {
  fig.held = on
  if (on) fig.embed?.pause()
  else wake(fig)
  paintFigStill(fig)
}

/** Start again, unless the reader has asked it to stand still. Every resume
 *  that is the page's idea rather than the reader's goes through here. */
function wake(fig) {
  if (!fig.held) fig.embed?.resume()
}

function paintFigStill(fig) {
  const b = fig.stillBtn
  if (!b) return
  const says = fig.held ? 'let this figure move again' : 'hold this figure still'
  b.innerHTML = icon(fig.held ? 'play' : 'pause')
  const name = document.createElement('span')
  name.className = 'fig-btn-label'
  name.textContent = says
  b.appendChild(name)
  b.setAttribute('aria-pressed', String(fig.held))
  b.title = says
}

/* ---- the icons in the figure bar -----------------------------------------
 * One box, one weight, one colour: currentColor, so the button's own state
 * carries them. The bar sits on top of the figure, where a word is a word
 * printed over the work, and it is repeated on every figure in the document.
 *
 * The label is not removed, only held back: it is a real <span> that is in
 * the accessibility tree at all times, so a screen reader names the button
 * whether or not anything is hovering, and the sighted reader gets the word
 * out on hover and on focus. An aria-label would have named the button and
 * left a mouse with nothing but a guess. */
const MOUSE = '<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round">'
  + '<rect x="7.4" y="3.4" width="9.2" height="17.2" rx="4.6"/>'
  + '<path d="M7.4 9.4h9.2"/></g>'
const BUTTON = '<path d="M12 3.4A4.6 4.6 0 007.4 8v1.4H12z" fill="currentColor"/>'
const WHEEL = '<rect x="11" y="4.9" width="2" height="3.6" rx="1" fill="currentColor"/>'

const ICON = {
  expand: '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M9 4H4v5"/><path d="M15 4h5v5"/><path d="M15 20h5v-5"/><path d="M9 20H4v-5"/></g>',
  camera: '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">'
    + '<path d="M3 8.5h3.5L8 6h8l1.5 2.5H21v11H3z"/><circle cx="12" cy="13.5" r="3.4"/></g>',
  page: '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M13 4h7v7"/><path d="M20 4l-9 9"/><path d="M18 14.5V20H4V6h5.5"/></g>',
  /* Two bars and a triangle, the pair everyone reads without being told. Filled
     rather than stroked: at the size these are drawn in a window corner a
     stroked bar is a line with a hole in it. */
  pause: '<g fill="currentColor"><rect x="7" y="5" width="3.6" height="14" rx="1.2"/>'
    + '<rect x="13.4" y="5" width="3.6" height="14" rx="1.2"/></g>',
  play: '<path d="M8 5.2 19 12 8 18.8z" fill="currentColor"/>',

  /* ---- the four mouse gestures -------------------------------------------
   * One mouse, drawn the same way every time, so the family reads as one
   * thing and only the mark changes. The body is 9 wide and 17 tall in the
   * middle; what tells them apart sits in the gutters either side of it, or
   * is a part of the mouse itself filled in.
   *
   * A filled left button is the whole of the click icon. It is the mark
   * everyone already knows, and anything added to it is noise. */
  click: MOUSE + BUTTON,
  drag: MOUSE + BUTTON
    + '<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M5.8 12H1.8"/><path d="M3.5 10.2 1.7 12l1.8 1.8"/>'
    + '<path d="M18.2 12h4"/><path d="M20.5 10.2 22.3 12l-1.8 1.8"/></g>',
  zoom: MOUSE + WHEEL
    + '<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M20.8 7.4v9.2"/><path d="M19.2 9 20.8 7.4 22.4 9"/>'
    + '<path d="M19.2 15 20.8 16.6 22.4 15"/></g>',
  move: MOUSE
    + '<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">'
    + '<path d="M2.6 8.2h3"/><path d="M1.2 12.4h4.4"/><path d="M2.6 16.6h3"/></g>',

  /* a blank key cap, for a sketch whose keys are too many to print */
  keys: '<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round">'
    + '<rect x="3.2" y="5.6" width="17.6" height="12.8" rx="3"/>'
    + '<path d="M7.4 14.6h9.2" stroke-linecap="round"/></g>',
}

export function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICON[name]}</svg>`
}

/** A button in the figure bar: an icon, and a name that comes out on hover. */
export function button(label, onClick, title = '', glyph = '') {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'fig-btn'
  if (glyph) b.innerHTML = icon(glyph)
  const name = document.createElement('span')
  name.className = 'fig-btn-label'
  name.textContent = label
  b.appendChild(name)
  if (title) b.title = title
  b.addEventListener('click', onClick)
  return b
}

/* ---- what you can do to this figure --------------------------------------
 * Not controls. These press nothing: they say what the sketch answers to, so
 * the figure does not need a sentence of instructions printed across it.
 *
 * Each line out of sketches.json is  <gesture>: <what it does>.  A mouse
 * gesture becomes an icon, because there is no word for it that is shorter
 * than the drawing. A key becomes a <kbd> with the key printed in it,
 * because there is one: the key is a single character, and a drawing of a
 * key cap with nothing in it tells you less than the letter does.
 *
 * It is in two pieces. The icons sit in the bar and are hidden from a screen
 * reader, because an icon is a picture of a word. The words themselves are a
 * list under the bar that is in the document at all times -- a screen reader
 * is given every line -- and is only invisible, by opacity, until a pointer
 * is over the bar or something in the bar takes focus. opacity and not
 * display, so that it is never out of the accessibility tree.
 *
 * It opens on the bar rather than on the figure, because a pointer crosses a
 * figure on its way elsewhere all day and a panel that opened each time
 * would be a panel printed over the work. The bar is a thin strip you have
 * to go to. Focus anywhere in it opens the panel too, so a reader tabbing
 * through finds out which keys do what -- the reader who most needs it. */
const ARROWS = ['↑', '↓', '←', '→']

/** The icons, in the bar. A picture of each line, and nothing a reader is
 *  read: the words are the panel's job. */
function doesRow(lines) {
  const row = document.createElement('div')
  row.className = 'fig-does'
  row.setAttribute('aria-hidden', 'true')
  for (const line of lines) {
    const at = line.indexOf(':')
    const raw = (at < 0 ? line : line.slice(0, at)).trim()
    const gesture = raw.toLowerCase()
    const item = document.createElement('span')
    item.className = 'does-item'
    // read off the raw gesture, so the cap carries the key as written: B, not b
    const keys = /^keys?\b\s*(.*)$/i.exec(raw)
    if (keys) {
      const which = keys[1].trim()
      const caps = which.toLowerCase() === 'arrows' ? ARROWS : which ? [which] : []
      if (caps.length) {
        for (const c of caps) {
          const cap = document.createElement('kbd')
          cap.textContent = c
          item.appendChild(cap)
        }
      } else {
        item.insertAdjacentHTML('beforeend', icon('keys'))
      }
    } else if (ICON[gesture]) {
      item.insertAdjacentHTML('beforeend', icon(gesture))
    } else {
      item.textContent = gesture          // a gesture with no icon: say it
    }
    row.appendChild(item)
  }
  return row
}

/** The words, under the bar: the whole of every line, always in the document
 *  and only sometimes in sight. */
function doesPanel(lines) {
  const panel = document.createElement('ul')
  panel.className = 'fig-does-panel'
  panel.setAttribute('aria-label', 'what you can do here')
  for (const line of lines) {
    const li = document.createElement('li')
    li.textContent = line
    panel.appendChild(li)
  }
  return panel
}

function toggleFullscreen(stage) {
  if (document.fullscreenElement === stage) document.exitFullscreen()
  else stage.requestFullscreen?.().catch(err => console.warn('fullscreen refused:', err.message))
}

/* ---- who runs and who sleeps -------------------------------------------- */
/** Give every figure up and forget them: a chapter is being swapped out from
 *  under us by a soft navigation (lib/reader.js). The room behind the pages is
 *  not touched — that is the point of navigating this way. */
export function resetFigures() {
  nearIO?.disconnect()
  screenIO?.disconnect()
  nearIO = screenIO = null
  for (const fig of [...registry]) release(fig)
  registry.length = 0
  queue = Promise.resolve()
}

/** Watch figures inside this element instead of inside the window. Book mode
 *  keeps every spread in the page, moved sideways, so "on screen" means inside
 *  the book's viewport; scrolling mode passes null and means the window. */
export function setScrollRoot(el) {
  if (el === ioRoot) return
  ioRoot = el ?? null
  if (registry.length) observe()
}

function observe() {
  if (!registry.length) return
  nearIO?.disconnect()
  screenIO?.disconnect()

  // near the viewport: worth having ready
  nearIO = new IntersectionObserver(entries => {
    for (const e of entries) {
      const fig = registry.find(f => f.el === e.target)
      if (!fig) continue
      if (e.isIntersecting) { fig.seenAt = performance.now(); if (fig.autoplay) boot(fig) }
      else retire(fig)
    }
  }, { root: ioRoot, rootMargin: ioRoot ? '0px' : NEAR })

  // actually on screen: worth spending frames on
  screenIO = new IntersectionObserver(entries => {
    for (const e of entries) {
      const fig = registry.find(f => f.el === e.target)
      if (!fig) continue
      if (e.isIntersecting) { fig.seenAt = performance.now(); wake(fig) }
      else fig.embed?.pause()
    }
  }, { root: ioRoot, rootMargin: '0px', threshold: 0 })

  for (const fig of registry) { nearIO.observe(fig.el); screenIO.observe(fig.el) }
  if (observe.wired) return
  observe.wired = true

  // A tab in the background should cost nothing at all.
  document.addEventListener('visibilitychange', () => {
    for (const fig of registry) {
      if (document.hidden) fig.embed?.pause()
      else if (isOnScreen(fig.el)) wake(fig)
    }
  })
}

function isOnScreen(el) {
  const r = el.getBoundingClientRect()
  if (!ioRoot) return r.bottom > 0 && r.top < innerHeight
  const v = ioRoot.getBoundingClientRect()
  return r.bottom > v.top && r.top < v.bottom && r.right > v.left && r.left < v.right
}

/** Start a figure, waiting its turn so two never load at once. */
function boot(fig, force = false) {
  if (fig.booted) { wake(fig); return queue }
  if (fig.kind !== 'sketch' && fig.kind !== 'embed') return queue
  if (!fig.autoplay && !force) return queue
  fig.booted = true
  makeRoom(fig)
  queue = queue.then(() => (fig.kind === 'sketch' ? bootSketch(fig) : bootEmbed(fig))).catch(err => {
    console.error(`[figure ${fig.title}]`, err)
    fig.booted = false
    setHint(fig, `this figure could not start: ${err.message}`)
  })
  return queue
}

async function bootSketch(fig) {
  setHint(fig, 'loading…')
  const sketch = await import(/* @vite-ignore */ fig.module)
  fig.embed = createEmbed(sketch, {
    stage: fig.stage,
    title: fig.title,
    params: fig.params,
    onHint: text => setHint(fig, text),
    onState: s => {
      fig.el.dataset.state = s
      if (fig.poster) fig.poster.hidden = s === 'running' || s === 'paused'
      if (s === 'gone' && fig.plate) fig.plate.hidden = false
      notify?.()
    },
  })
  await fig.embed.start()
  if (fig.held || !isOnScreen(fig.el)) fig.embed.pause()
}

async function bootEmbed(fig) {
  setHint(fig, 'loading…')
  const iframe = document.createElement('iframe')
  iframe.src = fig.src
  iframe.title = fig.title
  iframe.loading = 'lazy'
  iframe.allow = 'xr-spatial-tracking; fullscreen; autoplay'
  iframe.allowFullscreen = true
  iframe.addEventListener('load', () => { setHint(fig, ''); if (fig.poster) fig.poster.hidden = true })
  fig.stage.appendChild(iframe)
  fig.iframe = iframe
  fig.el.dataset.state = 'running'
  notify?.()
}

/** Pause what has scrolled away; give up the context of what is far away. */
function retire(fig) {
  fig.embed?.pause()
  const live = registry.filter(isLive)
  if (live.length > MAX_LIVE) release(fig)
}

/** Before booting, make sure there is a context free for it. */
function makeRoom(incoming) {
  const live = registry.filter(f => f !== incoming && isLive(f))
  if (live.length < MAX_LIVE) return
  live.sort((a, b) => a.seenAt - b.seenAt)                       // least recently seen first
  for (const fig of live.slice(0, live.length - MAX_LIVE + 1)) release(fig)
}

const isLive = f => (f.embed && f.embed.state !== 'gone') || !!f.iframe

function release(fig) {
  if (fig.embed) { fig.embed.dispose(); fig.embed = null }
  if (fig.iframe) { fig.iframe.remove(); fig.iframe = null }
  if (fig.poster) fig.poster.hidden = false
  if (fig.plate) fig.plate.hidden = false
  fig.booted = false
  fig.el.dataset.state = 'gone'
  setHint(fig, '')
  notify?.()
}

function setHint(fig, text) {
  if (fig.hintEl) fig.hintEl.textContent = text ?? ''
}

/* ---- the still -----------------------------------------------------------
 * One button, two jobs, because they are the same act: draw the figure as it
 * stands and keep the picture. The frame is rendered again immediately before
 * the canvas is read, because a WebGL drawing buffer is not kept after it has
 * been composited -- read a tick later and the file is blank.
 *
 * Reading, it is a picture for the reader: a PNG into their downloads, named
 * for the figure and the minute, so one save does not overwrite the last.
 *
 * On the dev server it is the figure's poster instead -- what print shows, and
 * what a browser with no WebGL shows. Set the figure up the way it should be
 * seen and press it; the server writes it into thesis/posters/ for the next
 * build (the thesis-posters plugin in vite.config.js). With dev set but no
 * server listening it falls back to the reader's download. */
async function saveShot(fig, btn) {
  const say = word => {
    if (!btn) return
    const was = btn.title
    btn.title = word
    setTimeout(() => { btn.title = was }, 1400)
  }
  const ctx = fig.embed?.ctx
  if (!ctx) { setHint(fig, 'start the figure first'); say('start the figure first'); return }
  ctx.renderer.render(ctx.scene, ctx.camera)

  if (isDev()) {
    const name = `${fig.id || 'figure'}.jpg`
    try {
      const res = await fetch(`/__poster/${name}`, {
        method: 'POST',
        body: ctx.renderer.domElement.toDataURL('image/jpeg', 0.82),
      })
      if (!res.ok) throw new Error(await res.text())
      setHint(fig, `saved into thesis/posters/${name} — build again to use it`)
      return
    } catch (err) {
      setHint(fig, '')                           // no server listening: it is a download
    }
  }

  const a = document.createElement('a')
  a.href = ctx.renderer.domElement.toDataURL('image/png')
  a.download = `${fig.id || 'figure'}-${stamp()}.png`
  document.body.appendChild(a)
  a.click()
  a.remove()
  say('saved')
}

/** yyyymmdd-hhmmss, so one save does not overwrite the last. */
export function stamp(d = new Date()) {
  const two = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`
    + `-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`
}
