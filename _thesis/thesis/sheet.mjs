// Build the chapters from the Google Sheet instead of from hand-written files.
//
//   node thesis/sheet.mjs              fetch the sheet and write thesis/generated/
//   node thesis/sheet.mjs --offline    use the last fetch, do not go to the network
//   node thesis/sheet.mjs --if-changed write nothing unless the sheet has moved
//
// The proposal is written in a spreadsheet, one row per block, and that is the
// document: thesis/chapters/*.md is a different one, not a copy of this. Rather
// than teach the build a second input language, this writes markdown — the
// language it already reads — so everything downstream (figures, windows, book
// mode, the navigator, print) works without knowing where the text came from,
// and the generated files can be read to see exactly what the sheet became.
//
// Five columns are needed:
//
//   Chapter              1 … 5            one chapter each, and its number
//   Chapter Title        The Ground       the chapter's title
//   Section Heading      Ontological …    ##
//   Section Subheading                    ###
//   Section text         the prose        a paragraph of markdown
//
// and three more are read if they are there, by any capitalisation:
//
//   Page                 7                a new page starts where this changes
//   Figure               embryos          this row is that figure; the text
//                                         beside it is its caption
//   Notes                inline           "inline" joins this row to the
//                                         paragraph above; anything else in
//                                         this column is a note to yourself
//   Window               left             this row stands in an opening on
//                                         that side of the spine: left or
//                                         right. On a row with a Figure it
//                                         is that figure's opening; on a
//                                         row with none it is an opening
//                                         with nothing in it but the room,
//                                         put where you put the row. "yes"
//                                         asks for an opening without
//                                         saying which side, and the
//                                         alternation chooses. Only the
//                                         book has a spine, so the
//                                         scrolling column ignores it.
//   Custom               yes              the page this row begins is set by
//                                         hand: its writing was made for that
//                                         page and is not to be treated as
//                                         text to pour. Only read on the row
//                                         that starts a page -- the row whose
//                                         Page is the new number -- because a
//                                         page has one beginning and looking
//                                         in several places for one answer is
//                                         how two of them end up disagreeing.
//                                         What the mark does to the layout is
//                                         not decided yet: for now it travels
//                                         through to the page as data-custom
//                                         and the build says how many it saw.
//
// Above the first Chapter the sheet can set a few things about the build
// itself. A row with no Chapter, a Section Heading that names a setting and
// the value in Section text:
//
//   Chapter  Chapter Title  Section Heading  Section Subheading  Section text
//                           tune                                 off
//
// See SETTINGS below for the names. The value is on/off (yes/no, true/false,
// 1/0 all read the same). A name that is not a setting is said so rather than
// quietly ignored, because a setting that does nothing and says nothing is
// worse than no setting at all.
//
// Row order is document order. There is no type column: a row with a Figure is
// a figure and every other row is a paragraph. The text is markdown and goes
// through untouched, so a cell that begins "- " is a bullet and one that begins
// "> " is a quotation — the marker lives in the cell rather than in a column
// beside it.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const THESIS = path.dirname(fileURLToPath(import.meta.url))
const OFFLINE = process.argv.includes('--offline')
const CACHE = path.join(THESIS, '.cache')
const OUT = path.join(THESIS, 'generated')

const doc = JSON.parse(fs.readFileSync(path.join(THESIS, 'thesis.json'), 'utf8'))
const sheet = doc.sheets
if (!sheet?.id || !sheet?.tabs?.blocks) {
  console.error('thesis.json has no sheets.id / sheets.tabs.blocks — nothing to fetch')
  process.exit(1)
}

const warnings = []
const warn = m => warnings.push(m)
const unchanged = []        // tabs whose fetch matched the cached copy exactly
// --if-changed: write nothing when every tab came back the same. The dev
// server polls with this so that reading the page is not interrupted by a
// rebuild every time round.
const IF_CHANGED = process.argv.includes('--if-changed')

/* ---- getting the CSV -----------------------------------------------------
 * The cache is what makes this usable on a train. A fetch that fails falls
 * back to it and says so; only a first run with no cache is fatal. */
async function tab(gid, name) {
  const cached = path.join(CACHE, `${gid}.csv`)
  const url = `https://docs.google.com/spreadsheets/d/${sheet.id}/export?format=csv&gid=${gid}`
  if (!OFFLINE) {
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const text = await res.text()
      // A sheet that is not shared answers 200 with a sign-in page, so the
      // status alone does not say the fetch worked.
      if (/^\s*<!DOCTYPE html/i.test(text)) throw new Error('got a sign-in page: the sheet is not link-viewable')
      fs.mkdirSync(CACHE, { recursive: true })
      // Did this fetch bring anything new? The caller uses it to decide
      // whether to write the chapters out again, which is what makes the
      // browser reload.
      if (fs.existsSync(cached) && fs.readFileSync(cached, 'utf8') === text) unchanged.push(name)
      fs.writeFileSync(cached, text, 'utf8')
      return text
    } catch (err) {
      if (!fs.existsSync(cached)) throw new Error(`could not fetch the ${name} tab, and there is no cached copy: ${err.message}`)
      warn(`could not fetch the ${name} tab (${err.message}); using the copy from ${fs.statSync(cached).mtime.toLocaleString()}`)
    }
  }
  if (!fs.existsSync(cached)) throw new Error(`no cached copy of the ${name} tab to work from`)
  return fs.readFileSync(cached, 'utf8')
}

/** RFC 4180 enough for Sheets: quoted fields, doubled quotes, CRLF inside. */
function parseCsv(text) {
  const rows = []
  let row = [], field = '', quoted = false
  const s = text.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++ } else quoted = false }
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (c !== '\r') field += c
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  const head = rows.shift() ?? []
  return rows
    .filter(r => r.some(c => c.trim()))
    .map(r => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])))
}

const slug = s => s.toLowerCase().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
// "Chapter 1: The Ground" under chapter "Chapter 1:" is just "The Ground"
// The Chapter column has been written both ways while the sheet is being
// reorganised -- "Chapter 3:" and plain "3" -- so the number is taken from
// either, and the prefix comes off the heading whichever way it was written.
// Without this a heading tidied in one place looks like a renumbering.
/* ---- a row ---------------------------------------------------------------
 * Only the five columns. A row that names no chapter cannot be placed on a
 * page, and a row with no text is an outline entry: a section that exists and
 * has not been written yet, which is worth showing as an empty heading. */
const COLUMNS = ['Chapter', 'Chapter Title', 'Section Heading', 'Section Subheading', 'Section text']

function checkColumns(rows) {
  if (!rows.length) throw new Error('that tab is empty')
  const missing = COLUMNS.filter(c => !(c in rows[0]))
  if (missing.length) {
    throw new Error(`that tab has no ${missing.map(c => `"${c}"`).join(', ')} column`
      + ` — it has ${Object.keys(rows[0]).filter(Boolean).map(c => `"${c}"`).join(', ')}`)
  }
}

// Page, Figure and Notes are looked up without regard to case or spacing,
// because "Page" and "page" are the same column to anyone typing it, and a
// column that is only read when it happens to be there should not also insist
// on a capital letter.
const pick = (r, name) => {
  const key = Object.keys(r).find(k => k.trim().toLowerCase() === name)
  return key ? (r[key] ?? '').trim() : ''
}

const read = r => ({
  chapter: (r.Chapter ?? '').trim(),
  title: (r['Chapter Title'] ?? '').trim(),
  heading: (r['Section Heading'] ?? '').trim(),
  subheading: (r['Section Subheading'] ?? '').trim(),
  text: (r['Section text'] ?? '').trim(),
  page: pick(r, 'page'),
  figure: pick(r, 'figure'),
  notes: pick(r, 'notes'),
  custom: pick(r, 'custom'),
  window: pick(r, 'window'),
})

/* ---- a row that is a note and not writing --------------------------------
 * A blank Chapter means "the same chapter as the row above", so a blank cell
 * cannot also mean "leave this row out" -- it would be filed under whichever
 * chapter it fell in. Nor can a number: every number is a chapter, 99 as much
 * as 1, and a note filed as chapter 99 is a chapter at the end of the
 * contents with the note printed in it. So the mark is a letter, written in
 * the Chapter column: n.
 *
 * The Chapter column is read before anything else about a row is, which is
 * what makes this reliable rather than a convention to remember. A marked row
 * is passed over wherever rows are read -- the writing, the settings at the
 * top, the windows tab -- and nothing of it carries: the chapter, the section
 * heading, the subheading and the page the writing was on are all still what
 * they were on the row above, so a note dropped between two paragraphs leaves
 * no seam in what is built.
 *
 * The one thing that still reads them is the update line the title page
 * carries, so the stamp can live on a note row rather than as a heading in
 * the first chapter.
 */
const NOTES = new Set(['n', 'no', 'note', 'notes', 'x', 'skip', '-', '--', '\u2014'])
const noted = v => NOTES.has(String(v ?? '').trim().toLowerCase())

// What a line of a cell is, for deciding whether the line under it belongs to
// the same thing. Empty means plain prose, which is a paragraph of its own.
const kindOf = line =>
  /^>/.test(line) ? 'quote'
  : /^([-*+]|\d+[.)])\s/.test(line) ? 'list'
  : /^\|/.test(line) ? 'table'
  : ''

// A page break, written as the directive the build reads. It closes itself —
// there is nothing to put inside a page break — and it is one string so that
// it travels as a block and can be recognised and lifted above a heading.
const NEWPAGE = ':::newpage'
// The same break, for a page whose writing was made for it. See Custom above.
const CUSTOMPAGE = ':::newpage custom=yes'

/* The Window column, as the attribute lib/book.js reads off the element.
 * Left or right names a side of the spine; anything else that is set asks
 * for an opening and leaves the side to the alternation. */
const side = r => {
  const v = r.window.toLowerCase()
  return v === 'left' || v === 'right' ? `opening=${v}` : ''
}

/* ---- the settings at the top of the sheet --------------------------------
 * The rows above the first Chapter are not writing: nothing downstream can
 * place them, and until now they were counted and warned about. They are the
 * one place in the sheet that is about the document rather than in it, which
 * makes them where a switch belongs -- so that turning the tuning panel off
 * does not mean remembering a command-line flag written down nowhere.
 */
const SETTINGS = {
  tune: 'the tuning panel in the pages. On unless this says off',
}

// on / off, written however it comes naturally.
const SWITCH = {
  on: true, yes: true, true: true, 1: true,
  off: false, no: false, false: false, 0: false,
}

/* ---- when she last pinned it ---------------------------------------------
 * The first rows of the sheet carry the line that says when the writing was
 * brought up to date: "Update December 11, 2026 at 12:22PM". The title page
 * said a month instead, typed into thesis.json once and true for as long as
 * nobody looked, so a reader was told the age of what they were holding by a
 * number that had stopped moving. This is the number that moves.
 *
 * It is taken exactly as she wrote it. The word in front of it is the page's
 * business and not the sheet's, so whatever introduces it here -- update,
 * updated, pinned, as of -- is dropped and only the stamp itself is kept. */
const STAMP = /^\s*(?:updated?|pinned|as of)\b[\s:.,\u2014-]*(.+?)\s*$/i
const stampIn = cells => {
  for (const cell of cells) {
    const m = cell && STAMP.exec(cell)
    if (m && /\d/.test(m[1])) return m[1]
  }
  return ''
}
function stampFrom(rows) {
  // A row marked n is hers to put wherever the line it carries belongs, and
  // is printed nowhere, so that is where a date she keeps moving wants to
  // live -- beside the writing it is about rather than above all of it. Any
  // cell of such a row will do, since nothing on it is read for anything
  // else, and the last one in the sheet is the one she wrote last.
  let noteStamp = ''
  for (const raw of rows) {
    const r = read(raw)
    if (!noted(r.chapter)) continue
    noteStamp = stampIn([r.subheading, r.heading, r.text, r.notes]) || noteStamp
  }
  if (noteStamp) return noteStamp

  // Nothing marked: the first rows of the sheet, where the stamp sat when it
  // was a heading above the writing rather than a note beside it.
  for (const raw of rows.slice(0, 12)) {
    const r = read(raw)
    const found = stampIn([r.subheading, r.heading])
    if (found) return found
  }
  return ''
}

function settingsFrom(rows) {
  const out = {}
  for (const raw of rows) {
    const r = read(raw)
    if (noted(r.chapter)) continue       // a note to herself, not a setting
    if (r.chapter) break                 // the writing has started
    if (!r.heading) continue             // a blank row, or a note to herself
    const name = r.heading.toLowerCase()
    if (!(name in SETTINGS)) {
      warn(`"${r.heading}" at the top of the sheet is not a setting -- the ones there are: `
        + Object.entries(SETTINGS).map(([k, what]) => `${k} (${what})`).join(', '))
      continue
    }
    const value = SWITCH[r.text.toLowerCase()]
    if (value === undefined) {
      warn(`"${name}" at the top of the sheet is set to "${r.text}", which is neither on nor off`)
      continue
    }
    out[name] = value
  }
  return out
}

/* ---- the chapters --------------------------------------------------------
 * Chapter Title, Section Heading and Section Subheading are written once, on
 * the first row of what they cover; the rows under them leave the cell blank.
 * So a blank cell means "the same as above", and the walk carries the last
 * value forward.
 *
 * The resets are the part that has to be right. A new chapter clears the
 * title, the heading and the subheading; a new heading clears the subheading;
 * a new subheading clears nothing. Without the middle one a heading inherits
 * the subheading of the heading before it, and its first paragraphs end up
 * filed under a section they have nothing to do with.
 *
 * Only a change resets: a cell that repeats the value above it is still the
 * same section. */
function chaptersFrom(rows) {
  checkColumns(rows)
  const chapters = new Map()
  let chapter = null, heading = null, subheading = null
  let pageNo = null, seenPages = new Set()
  let placed = 0, orphaned = 0, breaks = 0, figures = 0, inlined = 0, quotes = 0, customs = 0
  let windows = 0, pinned = 0, notes = 0

  for (const raw of rows) {
    const r = read(raw)

    // A note to herself. Nothing of it is carried: the chapter, the heading,
    // the subheading and the page are still what the row above left them.
    if (noted(r.chapter)) { notes++; continue }

    if (r.chapter && r.chapter !== chapter?.number) {
      chapter = chapters.get(r.chapter) ?? { number: r.chapter, title: '', titles: new Set(), sections: new Map() }
      chapters.set(r.chapter, chapter)
      heading = subheading = null
      // A chapter is its own document and starts on its own page, so the page
      // numbering starts again with it rather than carrying a break across.
      pageNo = null
      seenPages = new Set()
    }
    if (!chapter) {
      // A row with a Section Heading above the first chapter is a setting,
      // and settingsFrom() has already said whether it is a good one.
      if (r.text && !r.heading) orphaned++   // text above the first chapter is text on no page
      continue
    }
    if (r.title) { chapter.titles.add(r.title); if (!chapter.title) chapter.title = r.title }

    if (r.heading && r.heading !== heading) { heading = r.heading; subheading = null }
    if (r.subheading && r.subheading !== subheading) subheading = r.subheading
    if (r.subheading && !heading && !chapter.warnedLoose) {
      chapter.warnedLoose = true
      warn(`chapter ${chapter.number}: "${r.subheading}" is a Section Subheading with no Section`
        + ' Heading above it, so it has nothing to sit under')
    }

    /* ---- Page: where a new page starts ---------------------------------
     * The pages are measured in the browser. How many there are depends on
     * the window, the type size, and whether the reader has the book on at
     * all, so a page number cannot be an address -- there is nothing stable
     * for it to address. A *change* in it can be an instruction, and this is
     * that: start a new page here. Rows that repeat the number stay on it,
     * and the page still breaks on its own if it fills up first. */
    if (r.page && r.page !== pageNo) {
      const first = pageNo === null
      pageNo = r.page
      // A chapter's first page needs no break before it -- except a custom one,
      // which needs somewhere to carry the mark. A break at the top of a page
      // nothing has been written on yet does nothing (see lib/book.js), so the
      // extra one costs no page.
      const custom = SWITCH[r.custom.toLowerCase()] ?? !!r.custom
      if (custom) customs++
      if (!first || custom) section(chapter, heading, subheading).push(custom ? CUSTOMPAGE : NEWPAGE)
      if (seenPages.has(r.page)) {
        warn(`chapter ${chapter.number}: page "${r.page}" is started again further down the sheet`
          + ' — the rows of one page have to be together, because row order is the order of the writing')
      }
      seenPages.add(r.page)
      breaks++
    }

    /* ---- Figure: a figure of its own, in the flow ------------------------
     * The cell names one of the Processing sketches -- "embryos" -- and may
     * add attributes after it, "embryos width=full". A cell whose first word
     * already has an = is written out in full and goes through as it is, so
     * "image=plan.jpg" and "video=room.mp4" work too. The Section text beside
     * it is the caption, not a paragraph. */
    if (r.figure) {
      const [head, ...rest] = r.figure.split(/\s+/)
      const attrs = [head.includes('=') ? head : `processing=${head}`, ...rest, side(r)].filter(Boolean).join(' ')
      const lines = [`:::figure ${attrs}`, ...(r.text ? [r.text] : []), ':::']
      section(chapter, heading, subheading).push(lines.join('\n'))
      figures++
      if (r.window) pinned++
      continue
    }

    /* ---- Window: an opening with nothing in it ---------------------------
     * A figure makes its own opening; this is the other one -- the room seen
     * through the page, put where the writing wants it rather than wherever
     * the alternation happened to leave a gap. The Section text beside it is
     * its caption, as a figure's is. */
    if (r.window) {
      const open = [':::window', side(r)].filter(Boolean).join(' ')
      const lines = [open, ...(r.text ? [r.text] : []), ':::']
      section(chapter, heading, subheading).push(lines.join(String.fromCharCode(10)))
      windows++
      pinned++
      continue
    }

    /* ---- Notes "quote": an inset quotation ------------------------------
     * The box reserved on every page of v2. Write the quotation in Section
     * text and "quote" in Notes; anything after the word is the attribution,
     * so "quote Barad, 2007, p. 141" is the whole of it and there is no
     * second line to remember. It stands in the page's reserved box when
     * there is one free, and in the column where it was written when there
     * is not -- and always in the column when the book is off, where there
     * are no pages for a box to be reserved on. */
    const asQuote = /^\s*(?:inset\s+)?quotes?\b[\s:,-]*(.*)$/i.exec(r.notes)
    if (asQuote && r.text) {
      const cite = asQuote[1].trim()
      section(chapter, heading, subheading).push(
        [':::pullquote', r.text, ...(cite ? [`-- ${cite}`] : []), ':::'].join('\n'))
      quotes++
      continue
    }

    if (!r.text) {
      // An outline entry: a section that exists and has not been written yet.
      // Naming it is enough to make the heading appear, empty.
      section(chapter, heading, subheading)
      continue
    }
    // A line break inside the cell starts a new paragraph. That is the only
    // way to break one -- a row is a row -- and it is what Alt+Enter does in
    // Sheets. Blank lines are dropped, so pressing it twice is the same as
    // once, and a trailing one leaves no empty paragraph behind.
    //
    // Except where the lines are one thing written over several of them. A
    // quotation and its attribution, the items of a list, the rows of a table:
    // splitting those into paragraphs puts a blank line between lines that
    // have to touch, and markdown reads the result as several quotations, or
    // several lists of one item. So a run of lines carrying the same marker
    // stays together, and only plain prose is broken into paragraphs.
    const paras = []
    let runKind = null
    for (const line of r.text.split(/\r?\n/).map(t => t.trim()).filter(Boolean)) {
      const k = kindOf(line)
      if (k && k === runKind) paras[paras.length - 1] += `\n${line}`
      else { paras.push(line); runKind = k }
    }
    const list = section(chapter, heading, subheading)

    /* ---- Notes: "inline" runs the row on --------------------------------
     * These blocks were sorted as fragments, so two rows next to each other
     * are often two halves of one paragraph. "inline" in the Notes column
     * joins this row onto the one above instead of starting a paragraph of
     * its own. That one word is all the parser takes from this column:
     * anything else written there is a note to yourself and is ignored. */
    if (/\binline\b/i.test(r.notes)) {
      // Only prose runs on. A quotation, a list or a figure joined to the
      // paragraph above with a space would stop being one.
      const prev = list.length ? list[list.length - 1] : ''
      if (prev && !prev.startsWith(':::') && !kindOf(prev) && !kindOf(paras[0] ?? '')) {
        list[list.length - 1] = `${prev} ${paras.join(' ')}`
        inlined++
        continue
      }
      warn(`chapter ${chapter.number}: a row marked "inline" has no paragraph above it to join, so`
        + ` it starts one of its own — "${r.text.slice(0, 48)}${r.text.length > 48 ? '…' : ''}"`)
    }

    /* A run of the same marker holds across rows as well as across the lines
     * of one cell. The questions under a subheading are a row each, because a
     * row is what carries a page; written as list items they would otherwise
     * come out as five lists of one item -- five bullets with the spacing of
     * five lists between them and, to a screen reader, five lists. So a block
     * beginning with the same marker the block above it ended with is joined
     * to it by a single newline, and markdown reads the two as one list, one
     * quotation, one table. Plain prose is not joined: two paragraphs are two
     * paragraphs, which is what the Notes column's "inline" is for. */
    for (const para of paras) {
      const prev = list.length ? list[list.length - 1] : ''
      const k = kindOf(para.split('\n')[0])
      if (k && k === kindOf(prev.split('\n').pop()))
        list[list.length - 1] = `${prev}\n${para}`
      else list.push(para)
    }
    placed += paras.length
  }

  if (orphaned) warn(`${orphaned} row(s) have text before any Chapter, so they are on no page`)
  for (const ch of chapters.values()) {
    if (!ch.title) warn(`chapter ${ch.number} has no Chapter Title`)
    else if (ch.titles.size > 1) {
      warn(`chapter ${ch.number} is given ${ch.titles.size} different titles: `
        + [...ch.titles].map(t => `"${t}"`).join(', ') + ' — only the first is used')
    }
  }
  console.log(`  ${placed} block(s) placed`
    + (figures ? `, ${figures} figure(s)` : '')
    + (windows ? `, ${windows} empty opening(s)` : '')
    + (pinned ? `, ${pinned} of them put on a named side` : '')
    + (customs ? `, ${customs} page(s) set by hand` : '')
    + (quotes ? `, ${quotes} inset quote(s)` : '')
    + (breaks ? `, ${breaks} page(s)` : '')
    + (inlined ? `, ${inlined} row(s) run on` : '')
    + (notes ? `, ${notes} row(s) kept as notes` : ''))

  // The Chapter column decides the order of the chapters, so that moving one
  // is a change to a column rather than to four hundred rows. Row order still
  // decides everything within a chapter. Numbers sort as numbers; if they are
  // not all numbers, the order they were found in stands.
  const ordered = [...chapters.values()]
  if (ordered.every(c => /^\d+$/.test(c.number))) {
    ordered.sort((a, b) => Number(a.number) - Number(b.number))
  } else {
    warn('not every Chapter is a number, so the chapters are in the order their rows are in: '
      + ordered.map(c => `"${c.number}"`).join(', '))
  }

  // A page break asked for on the row that also starts a section belongs
  // *above* that section's heading, not under it — otherwise the heading is
  // left alone at the foot of the page the break was meant to end. The break
  // was pushed into the section's blocks, so it is lifted back out here.
  const liftBreak = (blocks, lines) => {
    if (blocks[0] === NEWPAGE || blocks[0] === CUSTOMPAGE) lines.push('', blocks.shift())
  }

  return ordered.map(ch => {
    const lines = []
    for (const [name, subs] of ch.sections) {
      if (name) liftBreak(subs.values().next().value ?? [], lines)
      if (name) lines.push('', `## ${name}`)
      for (const [sub, blocks] of subs) {
        if (sub) liftBreak(blocks, lines)
        if (sub) lines.push('', `### ${sub}`)
        for (const b of blocks) lines.push('', b)
      }
    }
    return { number: ch.number, title: ch.title || `Chapter ${ch.number}`, lines }
  })
}

/** The list of paragraphs under one heading and subheading, made if new.
 *  Keyed in the order first seen, so a heading that comes back further down
 *  the sheet carries on rather than starting a second section of that name. */
function section(chapter, heading, subheading) {
  const key = heading ?? ''
  if (!chapter.sections.has(key)) chapter.sections.set(key, new Map())
  const subs = chapter.sections.get(key)
  const subKey = subheading ?? ''
  if (!subs.has(subKey)) subs.set(subKey, [])
  return subs.get(subKey)
}

/* ---- the windows tab -----------------------------------------------------
 * One row per window, in the order a chapter's openings are filled.
 *
 * Here rather than between the paragraphs, because a row between paragraphs
 * says "after this sentence" and the sentence moves: how many pages a chapter
 * runs to depends on the reader's window and type size, so a figure placed in
 * the prose lands in a different opening on a different screen. A list says
 * "the third opening of chapter three", which is the same everywhere.
 *
 * Columns, read by any capitalisation. The first two are needed, the rest are
 * not:
 *
 *   Chapter      1              whose openings these are, written as the
 *                               Chapter column of the blocks tab writes it
 *   Interactive  embryos        the same language the Figure column takes: a
 *                               bare name is one of the Processing sketches,
 *                               a cell whose first word has an = goes through
 *                               whole, and attributes follow either
 *   Caption      Entanglement.  what sits under it
 *   Side         left           which side of the spine it has to be on, if
 *                               it has to be on one. Only the book has a
 *                               spine; the scrolling column ignores it
 *   Opening      3              the Nth opening of that chapter, counting
 *                               from the first. Blank takes the next free one
 *                               in row order, which is the usual case
 *
 * A row whose Interactive cell says "empty" asks for an opening with nothing
 * in it -- the hole still cut, the room showing through, and she free to come
 * and stand in it. It is not a row that does nothing: it holds its place in
 * the chapter's openings, so what is written after it lands where she put it
 * rather than sliding forward into the gap. There is nothing to build for one,
 * because an opening nothing was put in is already the room (see opening() in
 * lib/book.js); what the row does is move the rows after it along.
 */
const HOLD = new Set(['empty', 'none', 'room', 'blank', 'nothing', '-', '--', '—'])
const interactiveOf = r => pick(r, 'interactive') || pick(r, 'figure')
const isHold = r => HOLD.has(interactiveOf(r).trim().toLowerCase())

function windowsFrom(rows) {
  const by = new Map()
  // Which chapters hold an opening empty somewhere in their list. Those
  // chapters are numbered through: in them "the next free opening" is the
  // wrong answer for every row, not only the rows under the empty one -- the
  // empty opening is free, and whichever row is looking for one would take
  // it. Chapters with no empty row are left as they were, filling in turn.
  const counts = new Set()
  for (const r of rows) {
    const chapter = pick(r, 'chapter')
    if (chapter && !noted(chapter) && isHold(r)) counts.add(chapter)
  }
  // Where each chapter's list has got to, counting the empty rows.
  const place = new Map()
  let n = 0, held = 0
  for (const r of rows) {
    const chapter = pick(r, 'chapter')
    const interactive = pick(r, 'interactive') || pick(r, 'figure')
    if (noted(chapter)) continue         // a note to herself, not a window
    if (!chapter || !interactive) {
      if (chapter || interactive) {
        warn(`the windows tab has a row with ${chapter ? 'nothing to put in it' : 'no chapter'}`
          + ` -- "${chapter || interactive}"`)
      }
      continue
    }
    if (!place.has(chapter)) place.set(chapter, { next: 1 })
    const at = place.get(chapter)
    const counted = counts.has(chapter)
    const asked = Number(pick(r, 'opening'))
    const numbered = Number.isFinite(asked) && asked >= 1
    const nth = numbered ? asked : at.next
    at.next = nth + 1
    const caption = pick(r, 'caption') || pick(r, 'section text')
    if (isHold(r)) {
      held++
      if (caption) {
        warn(`the windows tab: an empty opening carries no caption`
          + ` -- "${caption}", chapter ${chapter}`)
      }
      // It goes down the list like any other row, as an opening claimed with
      // nothing in it. The build gives it something to stand on in the page,
      // because an opening the list says is empty has to be able to hold its
      // own against a figure the prose would otherwise put there.
      if (!by.has(chapter)) by.set(chapter, [])
      by.get(chapter).push({ interactive: '', empty: true, caption: '', side: '', nth: String(nth) })
      continue
    }
    const side = pick(r, 'side').toLowerCase()
    if (side && side !== 'left' && side !== 'right') {
      warn(`the windows tab: "${side}" is neither left nor right`
        + ` -- ${interactive}, chapter ${chapter}`)
    }
    if (side && counted && !numbered) {
      warn(`the windows tab: ${interactive} asks for the ${side}-hand page, and an`
        + ` empty row in chapter ${chapter} has already said which opening it`
        + ` stands in (opening ${nth}) -- the opening wins`)
    }
    if (!by.has(chapter)) by.set(chapter, [])
    by.get(chapter).push({
      interactive,
      caption,
      side: side === 'left' || side === 'right' ? side : '',
      // Numbered where she numbered it, and numbered anyway in a chapter
      // whose list holds an opening empty.
      nth: numbered || counted ? String(nth) : '',
    })
    n++
  }
  return { list: Object.fromEntries(by), n, held }
}


/* ---- write it out -------------------------------------------------------- */
const blocksCsv = await tab(sheet.tabs.blocks, 'blocks')
// The windows tab is optional: without one in thesis.json every opening is
// filled the way it always was, by what the prose hands it.
const windowsCsv = sheet.tabs.windows ? await tab(sheet.tabs.windows, 'windows') : null
const bothOld = unchanged.includes('blocks') && (!windowsCsv || unchanged.includes('windows'))
if (IF_CHANGED && bothOld && fs.existsSync(path.join(OUT, "chapters.json"))) {
  process.exit(0)        // nothing new in the sheet, and the chapters are already written
}
const rows = parseCsv(blocksCsv)
const settings = settingsFrom(rows)
const stamp = stampFrom(rows)
const chapters = chaptersFrom(rows)

// Written beside the real folder and moved into place at the end. The dev
// server watches thesis/generated/ and rebuilds when it changes, so emptying
// it and refilling it leaves a window in which the build runs against an
// empty folder and fails -- which the poll would walk into every time.
const TMP = OUT + '.writing'
fs.rmSync(TMP, { recursive: true, force: true })
fs.mkdirSync(TMP, { recursive: true })

const manifest = chapters.map((c, i) => {
  const name = `${String(i + 1).padStart(2, '0')}-${slug(c.title)}.md`
  const body = c.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
  fs.writeFileSync(path.join(TMP, name), `---\ntitle: ${c.title}\n---\n\n${body}`, 'utf8')
  return { file: name, slug: slug(c.title), number: c.number, title: c.title }
})

fs.writeFileSync(path.join(TMP, 'chapters.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
fs.writeFileSync(path.join(TMP, 'settings.json'),
  JSON.stringify(stamp ? { ...settings, stamp } : settings, null, 2) + '\n', 'utf8')
const win = windowsCsv ? windowsFrom(parseCsv(windowsCsv)) : { list: {}, n: 0, held: 0 }
fs.writeFileSync(path.join(TMP, 'windows.json'), JSON.stringify(win.list, null, 2) + String.fromCharCode(10), 'utf8')

// One move, rather than a delete and a slow refill.
fs.rmSync(OUT, { recursive: true, force: true })
fs.renameSync(TMP, OUT)

console.log(`sheet → ${OUT}`)
if (sheet.tabs.windows) {
  const chs = Object.keys(win.list).length
  console.log(`  windows tab: ${win.n} window(s) over ${chs} chapter(s)`
    + (win.held ? `, and ${win.held} opening(s) held empty` : ''))
} else {
  console.log('  no windows tab named in thesis.json — the openings take what the prose hands them')
}
for (const [k, v] of Object.entries(settings)) console.log(`  ${k}: ${v ? 'on' : 'off'}  (${SETTINGS[k]})`)
console.log(stamp
  ? `  pinned: ${stamp}  (the title page says this)`
  : '  no update line on a row marked n, or in the first rows of the sheet — the title page carries no date')
for (const c of manifest) {
  const words = fs.readFileSync(path.join(OUT, c.file), 'utf8').split(/\s+/).length
  console.log(`  ${c.file.padEnd(34)} ${String(words).padStart(6)} words`)
}
if (warnings.length) {
  console.log(`\n${warnings.length} thing(s) to fix in the sheet:`)
  for (const w of warnings) console.log(`  ! ${w}`)
}
