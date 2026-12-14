// Cutting the windows.
//
// A page is a sheet of near-black laid over the world. A window is a hole in
// that sheet: the reader sees straight through to the room behind, and the
// floating skin figure can come and stand in it. A figure is a window too —
// while its sketch is not running there is nothing in the opening but the
// world, and when it starts, its canvas fills the opening. She does not stand
// in those: a hole is cut for every opening, and only the ones written as
// :::window are offered to her.
//
// The hole is cut with clip-path: one path made of the sheet's own rectangle
// followed by a rounded rectangle per window, filled even-odd, so the inner
// subpaths are holes. The sheet is a sibling behind the page's text, so only
// the black is cut; nothing of the writing is clipped.
//
// Everything is measured from getBoundingClientRect, which reports where things
// actually are after the book's transform, so the same code serves the scrolling
// column and a spread sliding sideways.

const RADIUS = 6
const rect = (x, y, w, h) => `M${x},${y} H${x + w} V${y + h} H${x} Z`

function roundRect(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2))
  return `M${x + r},${y} H${x + w - r} A${r},${r} 0 0 1 ${x + w},${y + r}` +
         ` V${y + h - r} A${r},${r} 0 0 1 ${x + w - r},${y + h}` +
         ` H${x + r} A${r},${r} 0 0 1 ${x},${y + h - r}` +
         ` V${y + r} A${r},${r} 0 0 1 ${x + r},${y} Z`
}

const overlaps = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom
const area = r => Math.max(0, r.width) * Math.max(0, r.height)
const shared = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
                       * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
// How much of a window something has to cover before standing in it means
// standing behind that thing. The panel is a chip in one corner; an opening in
// the book is a whole page, and a corner of it is not the window.
const COVERED = 0.25
// And how much of a window has to be in sight before standing in it means
// being seen. In the book the next spread is parked immediately to the right
// of this one, so the opening on its left-hand page shows a few pixels at the
// edge of the screen and is, by the old test, on it.
const INSIGHT = 0.6
const inView = r => shared(r, { left: 0, top: 0, right: innerWidth, bottom: innerHeight }) >= area(r) * INSIGHT
const onScreen = r => r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight
// Daylight between the foot of the chapter nav and the panel standing over it.
const NAV_GAP = 12

export function createWindows({ world = null } = {}) {
  let queued = false
  let navClear = 0                 // what the last refresh added under the nav

  /** Recompute every hole and tell the world where its windows are. */
  function refresh() {
    // The standing window is fixed in the margin, and the margin is where the
    // sidenotes are. Writing laid over an opening is writing over the live
    // room -- unreadable while the figure moves behind it, and WCAG 1.4.3 and
    // 2.2.2 both have something to say about that -- so when anything in the
    // margin reaches the standing window, the window gives way. It is hidden
    // rather than taken out of the layout: a removed element has no rectangle,
    // so the next refresh would find nothing in its way and bring it straight
    // back, on and off for as long as the reader held still. Hidden, its place
    // is still known, and no hole is cut for it.
    //
    // Only while it is fixed. Below the gutter breakpoint it is a block in the
    // measure, where it is in the flow with everything else and nothing can be
    // over it. It is also a `.page > figure.window` itself there -- so without
    // skipping its own stage it would find its own opening in its way and give
    // way to itself, for as long as the page stayed open.
    const panel = document.querySelector('[data-panel]')
    const pr = panel && panel.getClientRects().length ? panel.getBoundingClientRect() : null

    const standing = document.querySelector('figure.window.her')
    if (standing) {
      const fixed = getComputedStyle(standing).position === 'fixed'
      const sr = standing.getBoundingClientRect()
      const inTheWay = fixed && [...document.querySelectorAll('.page > .sidenote, .page > figure.window .fig-stage')]
        .some(el => !standing.contains(el) && overlaps(el.getBoundingClientRect(), sr))
      standing.classList.toggle('her--busy', inTheWay)

      // The panel is fixed in the corner her window stands in, and the controls
      // are in the corner of the window: shut, it lies exactly over them. So
      // they step up over it rather than sit under it. Past a third of the
      // window's height the panel is open and covering the opening wholesale --
      // there is nothing left to press them against, and a control that cannot
      // be seen to be pressed is worse than none, so they go.
      const over = fixed && pr && overlaps(sr, pr) ? Math.round(sr.bottom - pr.top + 6) : 0
      const cap = Math.round(sr.height / 3)
      standing.style.setProperty('--tools-lift', `${Math.min(over, cap)}px`)
      standing.classList.toggle('her--covered', over > cap)
    }

    // The links out of a chapter are the last thing in the page, in the corner
    // the panel is fixed to: scrolled to the end, an open panel lies over them.
    // The panel does not move. It is the instrument, it is where the reader put
    // it, and what it is open for is watching her change while they change her.
    // So the page makes the room instead: the foot of the chapter grows by as
    // much of the panel as hangs below the nav, and the links come up clear.
    // What that costs is blank space under the last line, which is the one
    // place on a page where blank space is nothing.
    //
    // Measured from where the panel's top edge is, and not from the overlap
    // there happens to be right now. The overlap changes as the reader scrolls;
    // a clearance read off it would move the nav, find a new overlap, and grow
    // again at every frame. The panel is fixed, so its top is the same number
    // at every scroll position, and so is the answer -- which is why this
    // subtracts the clearance it gave last time before working out the next.
    //
    // Not in the book, where the nav is set into a leaf like everything else
    // and the margin under it would come out of the page it is on.
    const nav = document.querySelector('.chapter-nav')
    if (nav) {
      const nr = nav.getBoundingClientRect()
      const meets = pr && pr.left < nr.right && pr.right > nr.left &&
        !document.body.classList.contains('book')
      const below = document.documentElement.scrollHeight - (scrollY + nr.bottom) - navClear
      const want = meets ? Math.max(0, Math.round(innerHeight - pr.top + NAV_GAP - below)) : 0
      if (want !== navClear) {
        navClear = want
        nav.style.setProperty('--nav-clear', want + 'px')
      }
    }

    const stages = [...document.querySelectorAll('.fig-stage')].filter(el => !el.closest('.her--busy'))
    const boxes = stages.map(el => ({ el, rect: el.getBoundingClientRect() }))

    for (const sheet of document.querySelectorAll('.sheet')) {
      const sr = sheet.getBoundingClientRect()
      if (sr.width < 2 || sr.height < 2) { sheet.style.clipPath = 'none'; continue }
      const holes = boxes
        .filter(b => b.rect.width > 8 && b.rect.height > 8 && overlaps(b.rect, sr))
        .map(b => roundRect(b.rect.left - sr.left, b.rect.top - sr.top, b.rect.width, b.rect.height, RADIUS))
      sheet.style.clipPath = holes.length
        ? `path(evenodd, "${rect(0, 0, sr.width, sr.height)} ${holes.join(' ')}")`
        : 'none'
    }

    // Every opening is a hole in the sheet, but only the ones cut for her are
    // hers to stand in. A figure's opening belongs to the figure: her turning
    // up inside a sketch, a still or a video reads as a fault rather than as a
    // visit, so the world is told about :::window openings and nothing else.
    // Of those it wants the ones the reader can actually see, and not one the
    // panel is sitting over -- which matters most when the panel is open
    // precisely to retune how she looks.
    world?.setWindows(
      boxes
        .filter(b => onScreen(b.rect) && b.el.closest('figure.window'))
        .map(b => ({
          // The opening itself, not where it was. A window in the margin never
          // moves and could be known by its rectangle; one in the measure moves
          // with every scroll, and by the time the world compared rectangles it
          // had decided the window was gone and sent her off across the room.
          el: b.el.closest('figure.window'),
          rect: b.rect,
          open: !b.el.querySelector('canvas, iframe'),
          // Clear enough to stand in, which is two things. Not mostly off the
          // screen -- it stays in the list so that a window she is already in
          // is still recognised as itself while it scrolls, but she will not
          // be sent to one. And not covered by the panel: not "the panel
          // touches it", because in the book every other page is an opening
          // and the panel sits in the corner of whichever one is on the right,
          // which would rule that page out on every second turn.
          clear: inView(b.rect) && (!pr || shared(b.rect, pr) < area(b.rect) * COVERED),
        })),
    )
  }

  /** Ask for a refresh; several asks in one frame cost one recompute. */
  function schedule() {
    if (queued) return
    queued = true
    requestAnimationFrame(() => { queued = false; refresh() })
  }

  addEventListener('resize', schedule)
  addEventListener('scroll', schedule, { passive: true })

  return { refresh, schedule }
}
