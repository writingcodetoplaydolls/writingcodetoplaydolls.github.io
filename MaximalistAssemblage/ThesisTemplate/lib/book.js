// The open book.
//
// The same chapter, set as a two-page spread with two columns on each page and
// turned a spread at a time, instead of scrolled. The text is the text: nothing
// is written twice. The blocks the build produced are moved out of the scrolling
// column and poured into pages, and moved back if the reader turns the book off.
//
// The division of labour is the part worth knowing. The browser is better at
// typesetting than any script: each page is a two-column block of a fixed
// height, so the browser breaks paragraphs across the two columns itself,
// hyphenating and justifying as it goes. This file only decides *which blocks
// land on which page*, by pouring one block at a time into a page and asking
// after each whether it still fits:
//
//   a page overflows  →  take the block back, start a new page, put it there
//   a heading is left alone at the foot of a page  →  it goes forward with it
//   a figure the width of a page  →  spans both columns, text flows round it
//   a figure the width of a spread  →  a plate: a spread of its own
//
// Nothing is measured in advance and no height is hard-coded, so the same code
// sets a window of any shape, and re-sets it when the window changes.
//
// Print does not use any of this: the stylesheet flattens the pages back into
// one flow, and because a page's blocks are in reading order inside it, and the
// pages are in order, the flattened document reads correctly.

const isHeading = el => /^H[1-4]$/.test(el.tagName)
const isSpreadPlate = el => el.classList?.contains('fig--spread')
const isPagePlate = el => el.classList?.contains('fig--full') && !isSpreadPlate(el)
const isFigure = el => el.tagName === 'FIGURE'
// Her standing window belongs to the scrolling column. In the book every
// spread has an opening of its own, so it has nothing to do here.
const isHers = el => el.classList?.contains('her')
const SLACK = 2            // px: sub-pixel layout noise, not a real overflow

/* ---- where the window falls ----------------------------------------------
 * The first spread is all text: the chapter has to begin, and a title facing
 * a hole in the page begins nothing. From the second, every spread is one
 * page of writing facing one page that is nothing but opening — a figure, a
 * sketch, something to work, or where there is none of those, the room
 * itself. The opening changes hands each turn, starting on the left, so it is
 * never twice running under the same thumb.
 *
 * Counted over every spread the reader turns through, plates included, so the
 * alternation is the one they see rather than one the blocks happen to make.
 */
/* Which side of the spine an opening asks for, when the writing says. A
 * figure or a :::window carries it as data-opening, from the Window column of
 * the sheet. Anything else is placed by where it falls. */
/* A figure that came from the windows tab rather than from the prose. It is
 * at the foot of the chapter in the scrolling column, and here it is one of
 * the chapter's openings instead -- in the order the list was written. */
const isListed = el => el.dataset?.listed === '1'

/* A row of the list that asked for an opening with nothing in it. It is not
 * drawn: it is here to claim the opening, so a figure the prose would have
 * put there is moved on and the room is what the reader looks into. Once it
 * has claimed one it is replaced by the room itself, which is the same thing
 * the opening would have held had nobody asked. */
const isHold = el => el.dataset?.hold === '1'

const sideWanted = el => {
  const v = el?.dataset?.opening
  return v === 'left' ? 0 : v === 'right' ? 1 : null
}

// Unless there is no room to look into. On a machine whose browser would not
// give the page WebGL, an opening is a blank page, and half a book of blank
// pages is not a book: there the writing takes both pages as it used to, and
// a figure sets in the column it is written in.
const roomless = () => document.body.classList.contains('no-world')

/* A chapter set bare -- the threshold, which a reader meets twice: as the page
 * they arrive on and as chapter 0 of the document. It is short, a few hundred
 * words, and the rhythm the rest of the book is built on does not fit in it.
 * An opening every other turn would be most of what it is.
 *
 * So she stands in it once, on the right-hand page of the first spread, with
 * the writing facing her; after that it is writing to the end. A figure
 * written into it sets in the column as it does where there is no room to
 * look into, which is what plain() asks, with roomless() -- her choice here
 * and the browser's there, and the same answer either way. */
const doorway = () => document.body.classList.contains('bare')
const plain = () => roomless() || doorway()

// How long the opening stays on one page: at least three turns, at most five.
// Short of three, a change of side is the twitch the content rule is there to
// stop -- she is thrown across the screen before the reader has settled on the
// page she was in. Past five it is not a rhythm any more, it is a margin, and
// the facing page stops being somewhere she might appear. Between the two the
// change goes where the thing in the window changes, so the reader sees her
// move because something arrived, not because a counter came round.
const SIDE_RUN = [3, 5]

export function createBook({ page, host, onTurn }) {
  const blocks = []        // every block, in reading order, whoever is holding it
  let spreads = []
  // which side the last opening fell on, so the next one is the other
  let lastSide = null
  let index = 0
  let on = false
  let track, viewport, foot, prevBtn, nextBtn
  let resizeTimer = null
  let settleTimer = null

  /* ---- the furniture ---------------------------------------------------- */
  function build() {
    host.innerHTML = `
      <button class="turn prev" type="button" aria-label="previous page">&#8249;</button>
      <div class="book-viewport"><div class="book-track"></div></div>
      <button class="turn next" type="button" aria-label="next page">&#8250;</button>
      <div class="book-foot"><span class="folios"></span><span class="of"></span></div>`
    viewport = host.querySelector('.book-viewport')
    track = host.querySelector('.book-track')
    foot = host.querySelector('.book-foot')
    prevBtn = host.querySelector('.turn.prev')
    nextBtn = host.querySelector('.turn.next')
    prevBtn.addEventListener('click', () => turn(-1))
    nextBtn.addEventListener('click', () => turn(1))
    wireSwipe()
  }

  // .sheet is the page's black, behind its text: lib/windows.js cuts the
  // windows out of it so the room behind shows through.
  // .sheet is the page's black, behind its text. .leaf-slot is where an inset
  // quotation stands: a row in the page's flex column like the head and the
  // foot, so pagination accounts for it without being told — it measures
  // overflow on .leaf-body, and the body is simply shorter. It is empty, and
  // drawn as nothing, until something is put in it; the right-hand page is the
  // one offered, so a quotation falls on the recto or not at all.
  // The running head and the folio are written after the pour -- a page's head
  // is whatever heading it turned out to sit under, and its number is what it
  // turned out to be -- but they take up room on the page from the start, or
  // the writing would be measured against a page taller than the one it ends
  // up on and its last line would be cut off. So each stands a blank line
  // high while the pouring is done, and the words arrive into the room kept
  // for them.
  const leafHtml = kind => `<div class="sheet"></div><div class="leaf-head"> </div>` +
    `<div class="leaf-slot" data-slot="${kind}"></div>` +
    `<div class="leaf-body"></div><div class="leaf-foot"><span class="folio"> </span></div>`

  function makeSpread(want = null) {
    const el = document.createElement('div')
    el.className = 'spread'
    el.innerHTML = `<div class="pages"><div class="leaf leaf--verso">${leafHtml('figure')}</div>`
      + `<div class="spine"></div><div class="leaf leaf--recto">${leafHtml('quote')}</div></div>`
    const leaves = [...el.querySelectorAll('.leaf')].map(leaf => ({
      el: leaf,
      body: leaf.querySelector('.leaf-body'),
      head: leaf.querySelector('.leaf-head'),
      folio: leaf.querySelector('.folio'),
      slot: leaf.querySelector('.leaf-slot'),
    }))
    // One page of this spread is the opening, and the writing never goes
    // there: it is kept out of the list the pouring draws from, so no block
    // can land on it and nothing has to remember to skip it.
    // The first spread has no opening: the two pages a reader opens on are
    // both writing. After that they alternate, starting on the left -- and the
    // alternation is kept against the last opening made rather than counted
    // off the spread's number, because the writing can now ask for a side and
    // a counted rule would go on alternating from a number that no longer says
    // where the last window was.
    //
    // The threshold turns that around: the opening is the first thing, on the
    // right of the spread a reader opens, and it is the only one. See
    // doorway() above for why. A browser with no room to show has none at all,
    // there as anywhere else.
    const windowAt = roomless() ? null
      : doorway() ? (spreads.length === 0 ? 1 : null)
      : spreads.length === 0 ? null
      : want != null ? want
      : lastSide === 0 ? 1 : 0
    if (windowAt !== null) {
      leaves[windowAt].el.classList.add('leaf--window')
      lastSide = windowAt
    }
    track.appendChild(el)
    return {
      el, leaves, plate: false, windowAt,
      text: leaves.filter((_, i) => i !== windowAt),
    }
  }

  /** The page of this spread given over to the opening, if it has one. */
  const windowLeaf = s => s && s.windowAt != null ? s.leaves[s.windowAt] : null

  /** Stand a figure in this spread's opening. False if there is no room. */
  function placeFigure(s, fig) {
    const l = windowLeaf(s)
    if (!l || l.body.firstChild) return false
    // A figure that asked for a side waits rather than take the other one.
    // newSpread() reads the same wish off whatever is at the head of the
    // queue, so the spread it waits for is built with the opening it wanted.
    const want = sideWanted(fig)
    if (want != null && want !== s.windowAt) return false
    l.body.appendChild(fig)
    return true
  }

  /* An opening with nothing in it but the room. lib/windows.js cuts the hole
   * from the stage's rectangle and offers the opening to the world, so she can
   * come and stand in it; nothing here has to know how either of those works.
   * It is made rather than moved, so it is marked as this file's own and left
   * out of everything that counts the chapter's blocks. */
  function opening() {
    const fig = document.createElement('figure')
    fig.className = 'window leaf-opening'
    fig.dataset.fig = 'window'
    fig.dataset.title = 'the room'
    fig.dataset.made = '1'
    const stage = document.createElement('div')
    stage.className = 'fig-stage'
    stage.setAttribute('aria-hidden', 'true')
    fig.appendChild(stage)
    return fig
  }

  function makePlate(figure) {
    const el = document.createElement('div')
    el.className = 'spread spread--plate'
    const pages = document.createElement('div')
    pages.className = 'pages'
    pages.appendChild(figure)
    el.appendChild(pages)
    track.appendChild(el)
    return { el, leaves: [], plate: true, figure }
  }

  /* ---- pouring ----------------------------------------------------------- */
  function overflows(body) {
    return body.scrollWidth > body.clientWidth + SLACK || body.scrollHeight > body.clientHeight + SLACK
  }

  /* ---- a paragraph taller than a page --------------------------------------
   *
   * A page is its own fragmentainer: the browser breaks a paragraph across
   * the columns of one page, and will not carry it on to the next, because
   * the next page is a different box. So a paragraph longer than a page used
   * to have its foot cut off -- silently, in the reader's face, with the
   * warning only in the console. In a dissertation of paragraphs this long
   * that is most pages of most chapters.
   *
   * It is cut here instead, at the last word still on the page, and the rest
   * is set on the next one as a block of its own. Nothing of her writing is
   * the book's to lose.
   *
   * The cut is found by asking where each word landed, not by trying a split
   * and measuring: a range around one character reports whether it is still
   * in the page's box or in the overflow beside it, so a binary search over
   * the words finds the last one on the page in about nine measurements.
   *
   * The paragraph is the one she wrote, not a copy, so the cut is undone
   * before every repagination and before the book is turned off -- the
   * scrolling column gets her paragraph back whole, as one block. */
  const splits = []                    // { head, tail }, in the order they were made
  const CAN_SPLIT = new Set(['P'])

  /** Where every word in this block begins. */
  function wordStops(el) {
    const out = []
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const t = n.data
      for (let i = 0; i < t.length; i++) {
        const starts = /\S/.test(t[i]) && (i === 0 ? true : /\s/.test(t[i - 1]))
        if (starts) out.push({ node: n, offset: i })
      }
    }
    return out
  }

  /** Cut a block that overflows the page it is on, and give back the rest. */
  function splitToFit(block, body) {
    if (!CAN_SPLIT.has(block.tagName)) return null
    const stops = wordStops(block)
    if (stops.length < 2) return null
    const box = body.getBoundingClientRect()
    const range = document.createRange()
    const onPage = i => {
      const { node, offset } = stops[i]
      range.setStart(node, offset)
      range.setEnd(node, Math.min(node.length, offset + 1))
      const r = range.getBoundingClientRect()
      return r.bottom <= box.bottom + 1 && r.right <= box.right + 1
    }
    let lo = 0, hi = stops.length - 1, last = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (onPage(mid)) { last = mid; lo = mid + 1 } else hi = mid - 1
    }
    // the first word that is not on the page is where it is cut; a page that
    // cannot hold even one word of it is left alone rather than cut to nothing
    const at = stops[last + 1]
    if (last < 0 || !at) return null
    range.setStart(at.node, at.offset)
    range.setEnd(block, block.childNodes.length)
    const tail = document.createElement(block.tagName)
    tail.className = block.className
    tail.classList.add('runs-on')      // it is the same paragraph: no new indent
    tail.appendChild(range.extractContents())
    if (!tail.textContent.trim()) return null
    block.classList.add('splits')      // and no gap under it where the two meet
    splits.push({ head: block, tail })
    return tail
  }

  /** Put every paragraph that was cut back together. */
  function unsplit() {
    while (splits.length) {
      const { head, tail } = splits.pop()
      while (tail.firstChild) head.appendChild(tail.firstChild)
      tail.remove()
      const i = blocks.indexOf(tail)
      if (i >= 0) blocks.splice(i, 1)
      head.classList.remove('splits')
      head.normalize()
    }
  }

  function paginate() {
    if (!on) return                 // a repagination queued before the book was turned off
    unsplit()                       // her paragraphs whole again, to be cut where this size wants
    host.classList.add('book--setting')
    track.textContent = ''
    spreads = []

    let spread = null, leafIndex = 0
    lastSide = null
    const pending = []                 // figures waiting for an opening to stand in
    const listed = []                  // the chapter's windows, in the order written
    const newSpread = () => {
      spread = makeSpread(sideWanted(pending[0]))
      spreads.push(spread)
      leafIndex = 0
      if (pending.length && placeFigure(spread, pending[0])) pending.shift()
    }
    const leaf = () => spread.text[leafIndex]
    const body = () => leaf().body
    const spreadEmpty = () => spread.text.every(l => !l.body.firstChild)
      && !windowLeaf(spread)?.body.firstChild
    const dropIfEmpty = () => {
      if (!spread || !spreadEmpty()) return false
      spread.el.remove()
      spreads.pop()
      spread = null
      return true
    }
    // The next page that takes writing. After the first spread there is only
    // one of those on a spread, so this nearly always turns the page.
    const nextLeaf = () => { if (leafIndex + 1 < spread.text.length) leafIndex++; else newSpread() }
    // A page with a quotation standing on it is not empty, even with nothing
    // written on it yet: a figure given the whole page would cover it.
    const leafEmpty = () => !leaf().body.firstChild && !leaf().slot?.dataset.filled

    newSpread()
    for (const block of blocks) {
      // her standing window: it is the scrolling column's, and the book has
      // an opening on every spread instead
      if (isFigure(block) && isHers(block)) continue
      // The threshold is one spread of writing after another with no contents
      // to open and nothing before it, so the one link out of it cannot wait
      // at the end of the last page: a reader who stops turning anywhere else
      // has nowhere to go. It stands in the foot of the book instead, under
      // the right-hand page, on every spread. leave() puts it back in the
      // column where it was written, because it is still one of the page's
      // own blocks and nothing here removes it from them.
      if (doorway() && block.classList.contains('chapter-nav')) {
        foot.appendChild(block)
        continue
      }
      // the chapter's listed windows: held back, because the list says where
      // they go and the prose does not
      if (isFigure(block) && isListed(block) && !plain()) { listed.push(block); continue }
      // a page break asked for in the writing: start the next page here, and
      // put nothing on this one. An empty page is not left behind, because a
      // break at the top of a page it has not written on yet does nothing.
      // A page everywhere, the threshold included: the Page column of the
      // sheet numbers the pages themselves there, the one the room is on
      // among them, so a page is all this has to mean.
      if (block.classList.contains('newpage')) {
        if (!leafEmpty()) nextLeaf()
        continue
      }
      // an inset quotation: it belongs in the box reserved on the right-hand
      // page, not in the column. Only while that page is still empty — the
      // box is furniture in the page's flex column, so filling it after text
      // has been measured against it would push the foot of that text off the
      // page. If there is no free box, or no box at all (print has none, and
      // neither has a version whose stylesheet hides them), it stays where it
      // was written and sets in the column.
      if (block.classList.contains('pullquote')) {
        // the right-hand page, and only if it is a page of writing: where the
        // opening is on the right there is no box on this spread at all
        const target = spread.text.find(l => l.el.classList.contains('leaf--recto'))
        const slot = target?.slot
        if (slot && !slot.dataset.filled && !target.body.firstChild) {
          slot.dataset.filled = '1'
          slot.appendChild(block)
          // A layout with no version stylesheet has no box, and a version
          // may hide it. Asking after putting it there is the only honest
          // way to find out: the stylesheet decides, not this file.
          if (getComputedStyle(slot).display !== 'none') continue
          delete slot.dataset.filled
          slot.removeChild(block)
        }
      }
      // a figure asking for the whole spread: a plate, with nothing else on it
      if (isSpreadPlate(block)) {
        dropIfEmpty()
        spreads.push(makePlate(block))
        newSpread()
        continue
      }
      // Every other figure goes in an opening, never in the column. This
      // spread's if it is still free -- so the figure faces the writing that
      // introduces it -- and otherwise the next one's, which is one turn of
      // the page away.
      if (isFigure(block) && !plain()) {
        if (!placeFigure(spread, block)) pending.push(block)
        continue
      }
      // no room to look into: a figure the width of the page takes a page to
      // itself as it did before, and anything narrower sets in the column
      if (isPagePlate(block)) {
        if (!leafEmpty()) nextLeaf()
        leaf().el.classList.add('leaf--plate')
        leaf().body.appendChild(block)
        nextLeaf()
        continue
      }
      body().appendChild(block)
      if (!overflows(body())) continue

      // It does not fit. Take it back, and take a heading with it rather than
      // leave the heading alone at the foot of a page.
      body().removeChild(block)
      const last = body().lastElementChild
      const orphan = last && isHeading(last) && last.previousElementSibling ? last : null
      if (orphan) orphan.remove()
      nextLeaf()
      if (orphan) body().appendChild(orphan)
      body().appendChild(block)
      if (overflows(body())) {
        // Taller than a page even with the page to itself. Cut it, and let
        // the loop carry the rest on to the next page -- which may cut it
        // again, for a paragraph longer than two pages.
        const rest = splitToFit(block, body())
        if (rest) blocks.splice(blocks.indexOf(block) + 1, 0, rest)
        else console.warn('[book] this block is taller than a page and cannot be cut:', block)
      }
    }
    dropIfEmpty()

    // More figures than there were openings to put them in: give each one a
    // spread of its own rather than drop it. The facing page comes out blank,
    // which is what the end of a chapter looks like in any book.
    while (pending.length) {
      const before = pending.length
      newSpread()
      if (pending.length === before) break      // nowhere left to put it
    }

    /* The chapter's own windows, from the windows tab.
     *
     * These are not placed by where they fall -- they were written as a list,
     * and the list is the order the openings are filled in. A row that named
     * an opening by number takes that one; the rest take the free openings in
     * turn, and a row that asked for a side waits for an opening on it. What
     * the list does not reach stays the room, which is what an opening is for
     * when nothing has been put in it.
     *
     * A row that named an opening takes it even when the prose has already
     * put a figure there. The list is the chapter's word on what stands in
     * its openings -- that is what it is for -- and a Figure cell beside a
     * paragraph is the older way of saying the same thing, from before there
     * was a list. The figure that was standing there is moved to the nearest
     * opening with nothing in it rather than thrown out of the chapter, so it
     * stays within a turn or two of the writing that introduced it. */
    if (listed.length) {
      const openings = spreads
        .map(s => ({ s, l: windowLeaf(s) }))
        .filter(o => o.l)
      const free = o => !o.l.body.firstChild
      // The openings the list speaks for by number. A figure moved out of one
      // of them is not moved into another, or it would be moved again by the
      // row that asked for that one, and the reader would find it wherever
      // the cascade ran out.
      const claimed = new Set(listed
        .map(f => Number(f.dataset.nth))
        .filter(n => Number.isFinite(n) && n >= 1))
      /* Clear the opening at i for a row that named it, by moving whatever
       * the prose left standing there to the nearest opening still free and
       * unclaimed -- forward before back, because forward is the way the
       * reader is going. A side the moved figure asked for is kept if
       * anything free is on that side, and given up rather than leave it
       * nowhere; so is the claim, in the last resort, because an opening with
       * two figures in it is not a thing the page can draw.
       *
       * False when there is nothing to be done: the opening holds one of the
       * list's own, put there by a row above this one, or every other opening
       * is taken. Then the row gives way and takes a free opening in turn
       * below, because a window in the wrong opening is a smaller wrong than
       * a figure the reader never reaches. */
      const clear = i => {
        const sitting = openings[i].l.body.firstElementChild
        if (!sitting) return true
        if (isListed(sitting)) return false
        const near = [], spare = []
        for (let d = 1; d < openings.length; d++) {
          for (const j of [i + d, i - d]) {
            if (!openings[j] || !free(openings[j])) continue
            ;(claimed.has(j + 1) ? spare : near).push(openings[j])
          }
        }
        if (!near.length) near.push(...spare)
        if (!near.length) return false
        const want = sideWanted(sitting)
        const to = (want != null && near.find(o => o.s.windowAt === want)) || near[0]
        to.l.body.appendChild(sitting)
        return true
      }
      // first the ones that asked for an opening by number
      for (const fig of [...listed]) {
        const n = Number(fig.dataset.nth)
        if (!Number.isFinite(n) || n < 1) continue
        const o = openings[n - 1]
        if (!o || !clear(n - 1)) continue
        o.l.body.appendChild(fig)
        listed.splice(listed.indexOf(fig), 1)
      }
      // then the rest, in turn
      for (const o of openings) {
        if (!free(o)) continue
        const i = listed.findIndex(f => {
          const want = sideWanted(f)
          return want == null || want === o.s.windowAt
        })
        if (i >= 0) o.l.body.appendChild(listed.splice(i, 1)[0])
      }
      // more in the list than the chapter had openings: a spread each at the
      // end, the same as a figure the prose could not place
      if (listed.length) {
        pending.push(...listed.filter(f => !isHold(f)))
        listed.length = 0
        while (pending.length) {
          const before = pending.length
          newSpread()
          if (pending.length === before) break
        }
      }
    }


    // A row of the list that claimed an opening to keep it empty has done its
    // work the moment the figures are dealt out: the hold comes away and the
    // opening is left to the room, below, like any other that nothing was put
    // in. One that never found an opening -- a list longer than its chapter --
    // comes away too, because there is nothing for it to hold.
    for (const el of [page, host].flatMap(r => [...r.querySelectorAll('figure[data-hold="1"]')])) el.remove()

    // Every opening nothing was put in shows the room, which is the whole
    // reason the page is an opening and not a margin.
    for (const s of spreads) {
      const l = windowLeaf(s)
      if (!l || l.body.firstChild) continue
      l.el.classList.add('leaf--room')
      l.body.appendChild(opening())
    }

    /* Which page of the spread the opening is on.
     *
     * The alternation is a rhythm, and it is only a rhythm while the thing it
     * moves is the same thing. Nearly every opening in a chapter is the room:
     * she stood in the right-hand page, the reader turned, and she was thrown
     * across the screen into the left-hand one -- the same figure, somewhere
     * else, on every turn. That is not a rhythm, it is a twitch.
     *
     * So the side follows what is in the window rather than the count. An
     * opening holding what the one before it held keeps its side; the side
     * changes only where the thing changes. She stays where she was, and a
     * sketch arrives on the other page, which is a move that can be read.
     *
     * It is settled here, after everything has been placed, because when a
     * spread is made nothing is yet known about what will end up in its
     * opening: the windows tab is dealt out after the pour, and the room
     * takes whatever is left after that. Swapping the two pages of a finished
     * spread moves no writing off the spread -- the leaves are the same size
     * -- so nothing repaginates, and the heads and folios below are written
     * afterwards either way.
     *
     * A spread whose page of writing has a quotation standing in its box is
     * left where it is. The box is furniture of the right-hand page and there
     * is none on the left, so swapping that spread would either strand the
     * quotation on the window page or move it into a box not meant for it.
     * The run picks up from where such a spread actually sits. */
    const fillKey = l => {
      const fig = l.body.firstElementChild
      if (!fig) return 'room'
      if (fig.dataset.made === '1' || fig.dataset.fig === 'window') return 'room'
      return fig.id || [fig.dataset.fig, fig.dataset.module, fig.dataset.src].join('|')
    }
    const swapSides = s => {
      const [a, b] = s.leaves
      const an = [...a.body.childNodes], bn = [...b.body.childNodes]
      for (const n of an) b.body.appendChild(n)
      for (const n of bn) a.body.appendChild(n)
      for (const c of ['leaf--window', 'leaf--room']) {
        const onA = a.el.classList.contains(c)
        a.el.classList.toggle(c, b.el.classList.contains(c))
        b.el.classList.toggle(c, onA)
      }
      s.windowAt = s.windowAt === 0 ? 1 : 0
      s.text = s.leaves.filter((_, i) => i !== s.windowAt)
    }
    let want = null, lastKey = null, run = 0
    for (const s of spreads) {
      const l = windowLeaf(s)
      if (!l) continue                       // the first spread, and plates
      const key = fillKey(l)
      if (lastKey === null) { want = s.windowAt; run = 1 }
      else if (run >= SIDE_RUN[1] || (key !== lastKey && run >= SIDE_RUN[0])) {
        want = want === 0 ? 1 : 0
        run = 1
      } else run++
      lastKey = key
      const quoted = s.text.some(t => t.slot?.dataset.filled)
      if (s.windowAt !== want && !quoted) swapSides(s)
      want = s.windowAt
    }

    // running heads and page numbers, once the pages are settled
    let folio = 1
    for (const s of spreads) {
      if (s.plate) { s.el.dataset.folio = `${folio}–${folio + 1}`; folio += 2; continue }
      for (const l of s.leaves) {
        l.folio.textContent = folio++
        l.head.textContent = headingFor(l.body) || ' '
      }
    }
    host.classList.remove('book--setting')
    index = Math.min(index, Math.max(0, spreads.length - 1))
    show()
  }

  /** The section a page is in: its own first heading, or the last one before it. */
  function headingFor(body) {
    const own = body.querySelector('h2, h3')
    if (own) return own.dataset.short || own.textContent.trim()
    const first = body.firstElementChild
    if (!first) return null
    for (let i = blocks.indexOf(first) - 1; i >= 0; i--) {
      const b = blocks[i]
      if (b.tagName === 'H2' || b.tagName === 'H3') return b.dataset.short || b.textContent.trim()
    }
    return null
  }

  /* ---- turning ------------------------------------------------------------ */
  function show() {
    track.style.transform = `translateX(${-index * 100}%)`
    // Which spread the reader is on, for anything that wants to know without
    // measuring. A figure standing in an opening fades out with the page it
    // was on and the next one fades in, so the two do not slide past each
    // other as two solid things; the room does not fade here, because an
    // opening with nothing in it is a hole and a hole has no opacity -- she
    // crosses it herself, in lib/world.js.
    spreads.forEach((s, i) => s.el.classList.toggle('spread--here', i === index))
    prevBtn.disabled = index === 0
    nextBtn.disabled = index >= spreads.length - 1
    const here = spreads[index]
    foot.querySelector('.folios').textContent = here
      ? here.plate ? here.el.dataset.folio : here.leaves.map(l => l.folio.textContent).join('–')
      : ''
    foot.querySelector('.of').textContent = spreads.length ? `spread ${index + 1} of ${spreads.length}` : ''
    onTurn?.(current())

    // ...and again once the spread has stopped sliding. The track moves by a
    // transform over a third of a second, so anything measured now is at its
    // old place on the screen. The page's own layout does not care — a page
    // and the windows cut in it move together — but the room behind does: it
    // is handed absolute screen rectangles, and it would stand her in front
    // of where the window used to be. A timer rather than transitionend,
    // because with reduced motion there is no transition and no event.
    clearTimeout(settleTimer)
    settleTimer = setTimeout(() => onTurn?.(current()), 380)
  }

  function turn(by) { go(index + by) }

  function go(n) {
    const next = Math.max(0, Math.min(spreads.length - 1, n))
    if (next === index) return
    index = next
    show()
  }

  /** What is on the spread now: its blocks, and the heading it sits under. */
  function current() {
    const s = spreads[index]
    if (!s) return { index, count: spreads.length, blocks: [], heading: null }
    // the chapter's own blocks: an opening this file made is furniture, not
    // something the reader is anywhere in
    const inside = s.plate ? [s.figure]
      : s.leaves.flatMap(l => [...l.body.children]).filter(el => !el.dataset.made)
    let heading = [...inside].reverse().find(b => b.tagName === 'H2' || b.tagName === 'H3') ?? null
    if (!heading) {
      const first = inside[0]
      for (let i = blocks.indexOf(first) - 1; first && i >= 0; i--) {
        if (blocks[i].tagName === 'H2' || blocks[i].tagName === 'H3') { heading = blocks[i]; break }
      }
    }
    return { index, count: spreads.length, blocks: inside, heading }
  }

  /** Turn to whatever spread holds this element (or this id). */
  function goToElement(target) {
    const el = typeof target === 'string' ? document.getElementById(target) : target
    if (!el) return false
    const spread = spreads.findIndex(s => s.el.contains(el))
    if (spread < 0) return false
    go(spread)
    return true
  }

  /* ---- keys, swipe, resize ------------------------------------------------ */
  // A sketch in a figure uses the arrow keys to walk, so the book keeps its
  // hands off them whenever the pointer is over a figure.
  function onKey(e) {
    if (!on || e.metaKey || e.ctrlKey || e.altKey) return
    if (document.querySelector('.fig-stage:hover')) return
    if (e.target.closest?.('input, textarea, [contenteditable], .lil-gui')) return
    const back = e.key === 'ArrowLeft' || e.key === 'PageUp'
    const fwd = e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' '
    if (back) { e.preventDefault(); turn(-1) }
    else if (fwd) { e.preventDefault(); turn(1) }
    else if (e.key === 'Home') { e.preventDefault(); go(0) }
    else if (e.key === 'End') { e.preventDefault(); go(spreads.length - 1) }
  }

  function wireSwipe() {
    let x0 = null, y0 = null
    viewport.addEventListener('pointerdown', e => {
      if (e.target.closest('.fig-stage')) return          // dragging a scene, not turning a page
      x0 = e.clientX; y0 = e.clientY
    })
    viewport.addEventListener('pointerup', e => {
      if (x0 === null) return
      const dx = e.clientX - x0, dy = e.clientY - y0
      x0 = null
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) turn(dx < 0 ? 1 : -1)
    })
  }

  function onResize() {
    if (!on) return
    clearTimeout(resizeTimer)
    // hold the reader's place: the first block of the spread they are on
    const anchor = current().blocks[0] ?? null
    resizeTimer = setTimeout(() => {
      paginate()
      if (anchor) goToElement(anchor)
    }, 180)
  }

  /* ---- on and off --------------------------------------------------------- */
  function enter() {
    if (on) return
    if (!track) build()
    if (!blocks.length) blocks.push(...[...page.children].filter(el => !el.classList.contains('sheet')))
    on = true
    document.body.classList.add('book')
    paginate()
    addEventListener('keydown', onKey)
    addEventListener('resize', onResize)
  }

  function leave() {
    if (!on) return
    on = false
    clearTimeout(resizeTimer)                          // or it would pour the blocks back out again
    clearTimeout(settleTimer)
    resizeTimer = settleTimer = null
    unsplit()                                          // her paragraphs whole again
    for (const b of blocks) page.appendChild(b)        // back into the scrolling column, in order
    track.textContent = ''
    spreads = []
    document.body.classList.remove('book')
    removeEventListener('keydown', onKey)
    removeEventListener('resize', onResize)
    onTurn?.({ index: 0, count: 0, blocks: [], heading: null })
  }

  return {
    enter, leave, go, turn, goToElement, paginate, current,
    get on() { return on },
    get viewport() { return viewport },
    get count() { return spreads.length },
  }
}
