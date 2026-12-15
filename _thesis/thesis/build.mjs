// Build the dissertation pages from the chapters in thesis/chapters/.
//
//   node thesis/build.mjs            → thesis/preview/   (read at https://localhost:5173/thesis/preview/)
//   node thesis/build.mjs --site     → site/MaximalistAssemblage/   (for the GitHub Pages repo)
//
// The tuning panel is built into every page unless --no-tune, or `tune: off`
// at the top of the sheet, says to leave it out. Open a page with ?tune=on.
//
// --base=/some/folder/ with --site writes the same pages for a different place
// in the Pages repo, and puts them in site/<last segment>/ to be copied there:
//
//   node thesis/build.mjs --site --base=/MaximalistAssemblage/ThesisTemplate/
//     → site/ThesisTemplate/, to be copied to MaximalistAssemblage/ThesisTemplate/
//
// The sketches and the models do not move with the pages: they stay at
// /MaximalistAssemblage/ArtifactAssemblage/ and /assets/ either way.
//
// Markdown in, static HTML out: no bundler, no framework, no dependencies.
// The pages are plain files with an import map, exactly like the sketch pages
// tools/export_site.mjs writes, so they work the same whether they are served
// by Vite here or by GitHub Pages after being copied into the repo by hand.
//
// The difference between the two modes is only where things are:
//
//                     dev                             site
//   pages             thesis/preview/                 site/MaximalistAssemblage/
//   three, lil-gui    /node_modules/… (offline)       jsdelivr, pinned to the installed versions
//   a sketch          /src/sketches/<name>.js         /MaximalistAssemblage/ArtifactAssemblage/<Tests|Works>/<name>/sketch.js
//   assets            /models/… (Vite serves public/) /assets/models/… (rewritten by export_site)
//
// A sketch asks for its models with a page-relative path ('./models/room.glb'),
// and a chapter page does not sit at the root. On the site that is already
// handled: export_site.mjs rewrites those paths to '/assets/models/…'. On the
// dev server the small 'thesis-preview-assets' plugin in vite.config.js sends
// /thesis/preview/<public folder>/… back to /<public folder>/…, which is where
// Vite serves public/. Neither mode needs a <base> element, so in-page anchors
// (#a-section, #fig-cube) stay what they say they are.
//
// Run export_site.mjs BEFORE this in site mode: it clears site/ wholesale, and
// it is what puts the sketch modules where the figures here import them from.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SITE_MODE = process.argv.includes('--site')
// --slots=<file>: also write every window and figure out as CSV, to seed the
// sheet that says what goes in them. See "The figures sheet" in the README.
const SLOTS_OUT = process.argv.find(a => a.startsWith('--slots='))?.slice(8)
// --variant=<id>: which version of the page this is. Versions differ by one
// stylesheet and live in their own folders, so building one never overwrites
// another. See thesis/variants/ and "versions" in thesis.json.
// Falls back to the document's default version rather than to no version at
// all. A page with no variant is styled by no version stylesheet at all --
// book.css holds only what every version would share -- so the preview was
// showing a layout that does not exist anywhere, and measuring it said
// nothing about the document.
const VARIANT = process.argv.find(a => a.startsWith('--variant='))?.slice(10)
  ?? JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'thesis.json'), 'utf8')).defaultVersion
  ?? ''
// The tuning panel is built into the pages unless something asks for it to
// be left out. The controls are part of the document rather than a debug
// build of it: she tunes the figure on the page she is reading, on whatever
// machine she is at, without a flag to remember. --no-tune leaves the panel
// out, and so does `tune: off` at the top of the sheet. --tune wins over
// both, so the controls can always be asked for outright.
const TUNE_FLAG = process.argv.includes('--tune')
const NO_TUNE = process.argv.includes('--no-tune')
const THESIS = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(THESIS, '..')
// Where the published document's parts go in the Pages repository. They are
// in three folders now — the engine, the pages, the figures — so one base is
// not enough, and they are named in thesis.json rather than here because that
// is a fact about the repository, which has already been rearranged twice.
const docFor = () => JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'thesis.json'), 'utf8'))
const SITE = (() => {
  const d = (docFor().site ?? {})
  const at = (key, fallback) => {
    const v = d[key] ?? fallback
    return v.endsWith('/') ? v : v + '/'
  }
  return SITE_MODE
    ? {
        pages: at('pages', '/MaximalistAssemblage/Dissertation/') + (VARIANT ? VARIANT + '/' : ''),
        chooser: at('pages', '/MaximalistAssemblage/Dissertation/'),
        threshold: at('threshold', '/MaximalistAssemblage/Threshold/'),
        variants: at('lib', '/MaximalistAssemblage/ThesisTemplate/lib/').replace(/lib\/$/, 'variants/'),
        lib: at('lib', '/MaximalistAssemblage/ThesisTemplate/lib/'),
        figures: at('figures', '/MaximalistAssemblage/ArtifactAssemblage/figures/'),
        writing: at('writing', '/MaximalistAssemblage/Dissertation/writing_chapters_sections/'),
        sketches: at('sketches', '/MaximalistAssemblage/ArtifactAssemblage/'),
        assets: at('assets', '/assets/'),
      }
    // Dev keeps one folder: everything sits under thesis/preview/, and
    // public/ is served at the root by Vite.
    : {
        // One folder, so no version segment: the pages are written flat into
        // thesis/preview/, and a URL with the version in it pointed at files
        // that are not there -- every link in the preview led nowhere.
        pages: '/thesis/preview/',
        chooser: '/thesis/preview/',
        threshold: '/thesis/preview/threshold.html',
        lib: '/thesis/preview/lib/',
        variants: '/thesis/preview/variants/',
        figures: '/thesis/preview/posters/',
        writing: '/thesis/preview/writing/',
        sketches: null,              // dev imports sketches straight from src/
        assets: '/',
      }
})()
const BASE = SITE.pages
// What the last publish wrote, so the next one can take exactly that back.
// Beside the engine rather than at the top of MaximalistAssemblage, and
// without a leading dot: a hidden file cannot be checked, and this one has to
// be there before a publish will delete anything.
const MANIFEST_NAME = 'ThesisTemplate/published-files.json'

// Everything the published document writes, and where. The staging copy under
// site/ mirrors the repository, so a folder here is a folder there.
const OUT_ROOT = path.join(ROOT, 'site')
const under = url => path.join(OUT_ROOT, url.replace(/^\/|\/$/g, '').split('/').join(path.sep))
const OUT = SITE_MODE ? under(SITE.pages) : path.join(THESIS, 'preview')
const OUT_LIB = SITE_MODE ? under(SITE.lib) : path.join(OUT, 'lib')
const OUT_FIGS = SITE_MODE ? under(SITE.figures) : path.join(OUT, 'posters')
const OUT_WRITING = SITE_MODE ? under(SITE.writing) : null
// The threshold is one page outside the document: a folder of its own on the
// site, one file in the preview, because the preview is a single folder.
const OUT_THRESHOLD = SITE_MODE
  ? path.join(under(SITE.threshold), 'index.html')
  : path.join(THESIS, 'preview', 'threshold.html')

const doc = JSON.parse(fs.readFileSync(path.join(THESIS, 'thesis.json'), 'utf8'))

/* ---- the Processing sketches ---------------------------------------------
 * Amy's Processing sketches, ported to p5 and each published as its own small
 * page, which a figure holds in a frame. They are named rather than linked:
 *   :::figure processing=embryos
 * so a cell in the sheet carries a name and not a URL that would have to be
 * rewritten the next time the repository is rearranged.
 *
 * They are copied to the site by this build and listed in the manifest, so
 * they are published and pruned like everything else it writes. */
const PROCESSING_DIR = path.join(THESIS, 'processing')
const PROCESSING = fs.existsSync(path.join(PROCESSING_DIR, 'sketches.json'))
  ? JSON.parse(fs.readFileSync(path.join(PROCESSING_DIR, 'sketches.json'), 'utf8')).sketches ?? {}
  : {}
const PROCESSING_AT = SITE_MODE ? `${SITE.sketches}processing/` : '/thesis/preview/processing/'
const OUT_PROCESSING = SITE_MODE ? under(PROCESSING_AT) : path.join(OUT, 'processing')

/* ---- where the chapters come from ----------------------------------------
 * "chapters": "sheet" in thesis.json means the document is written in the
 * Google Sheet and thesis/sheet.mjs has turned it into markdown under
 * thesis/generated/. A list of entries, as before, means the hand-written
 * files in thesis/chapters/. The build does not care which: both are markdown
 * by the time it reads them, so figures, windows, book mode and print work the
 * same either way. */
const FROM_SHEET = doc.chapters === 'sheet'
const GENERATED = path.join(THESIS, 'generated')
const CHAPTER_DIR = FROM_SHEET ? GENERATED : path.join(THESIS, 'chapters')
if (FROM_SHEET) {
  const manifest = path.join(GENERATED, 'chapters.json')
  if (!fs.existsSync(manifest)) {
    console.error('thesis.json says the chapters come from the sheet, but thesis/generated/ is empty.')
    console.error('Run:  node thesis/sheet.mjs')
    process.exit(1)
  }
  doc.chapters = JSON.parse(fs.readFileSync(manifest, 'utf8'))
}

/* What the top of the sheet asked for, which thesis/sheet.mjs has written
 * down beside the chapters. Only the panel so far, and the panel is on
 * unless the sheet says otherwise: `tune: off` is the thing that has to be
 * asked for, not `tune: on`. The flag still wins over the sheet either way,
 * so there is always a way to see the controls, or to be rid of them, from
 * the command line without editing the document to get at them. */
const SHEET_SETTINGS = (() => {
  const file = path.join(GENERATED, 'settings.json')
  if (!FROM_SHEET || !fs.existsSync(file)) return {}
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return {} }
})()
const TUNE_MODE = TUNE_FLAG || (!NO_TUNE && SHEET_SETTINGS.tune !== false)

/* What the title page says under the byline. The sheet's own update line is
 * the date of record -- it moves when she writes, which a month typed into
 * thesis.json does not -- and "Pinned" is this page saying what that date
 * means: the writing as she left it at that moment, not a draft of something
 * else. thesis.json's date is what is left if the sheet says nothing. */
const PINNED = (() => {
  const stamp = typeof SHEET_SETTINGS.stamp === 'string' ? SHEET_SETTINGS.stamp.trim() : ''
  return stamp ? `Pinned ${stamp}` : (doc.date || '')
})()
// Everything in public/ is served at the root by Vite and copied to
// site/assets/<folder> by tools/export_site.mjs, so a path into it differs
// between the two modes. Anything the world is given — the models, and the
// body module when there is one — is resolved against this.
const PUBLIC_BASE = SITE.assets
const ASSETS = PUBLIC_BASE + 'models/'

/** A path into public/, written relative in thesis.json, made absolute for
 *  this mode. A path that is already absolute, or a URL, is left alone. */
const inPublic = p => (!p || /^([a-z]+:)?\/\//i.test(p) || p.startsWith('/'))
  ? p
  : PUBLIC_BASE + p.replace(/^\.?\//, '')
let PLACES = []        // every place in the document, in reading order (lib/navigator.js)

/* ---- addressing a slot ---------------------------------------------------
 * Every window and figure gets an address built from where it is in the
 * document rather than where it is in a file: chapter slug, section slug, and
 * which slot that is within the section, counting from 1. A chapter split into
 * one file per section keeps every one of those, so the sheet does not have to
 * be rewritten when the files are rearranged.
 *
 * heading tracks the section being rendered. Level 2 and 3 both count: a
 * figure under "1.1 Rationale" is addressed by that and not by the "1. Design
 * of the search" it sits under, because the finer address is the one that
 * stays put when sections move. */
let SLOTS = []
let heading = null         // { id, text } of the section being rendered
let slotNo = new Map()     // section id -> how many slots it has had so far

function addressOf(chapterSlug) {
  const sec = heading?.id ?? ''
  const n = (slotNo.get(sec) ?? 0) + 1
  slotNo.set(sec, n)
  return {
    address: sec ? `${chapterSlug}#${sec}:${n}` : `${chapterSlug}:${n}`,
    section: heading?.text ?? '',
    slot: n,
  }
}
const warnings = []
const warn = m => { warnings.push(m); }

/* ---- where a sketch lives ------------------------------------------------
 * tools/export_site.mjs is the one place that decides whether a sketch is a
 * Test or a Work and whether it goes to the site at all. Importing it would
 * run it (it clears site/ at the top level), so its table is read as text.
 * A sketch it keeps off the site (site: false) has no module to import on the
 * published page: embed its standalone page instead, with embed=… */
function readSketchTable() {
  const file = path.join(ROOT, 'tools', 'export_site.mjs')
  const table = {}
  if (!fs.existsSync(file)) return table
  const src = fs.readFileSync(file, 'utf8')
  const block = src.slice(src.indexOf('const SKETCHES'), src.indexOf('// The notes in docs/'))
  for (const m of block.matchAll(/^\s*'?([\w-]+)'?:\s*\{([^\n]*)$/gm)) {
    const [, name, rest] = m
    const kind = /kind:\s*'(test|work)'/.exec(rest)?.[1]
    if (!kind) continue
    table[name] = { kind, onSite: !/site:\s*false/.test(rest) }
  }
  return table
}
const SKETCHES = readSketchTable()
const SECTION_DIR = { test: 'Tests', work: 'Works' }

function sketchModule(name) {
  const file = path.join(ROOT, 'src', 'sketches', name + '.js')
  const folder = path.join(ROOT, 'src', 'sketches', name, 'index.js')
  if (!fs.existsSync(file) && !fs.existsSync(folder)) {
    warn(`no sketch called "${name}" in src/sketches/`)
    return null
  }
  if (!SITE_MODE) return `/src/sketches/${name}${fs.existsSync(file) ? '.js' : '/index.js'}`
  const spec = SKETCHES[name]
  if (!spec) { warn(`"${name}" is not in SKETCHES in tools/export_site.mjs, so it is not on the site`); return null }
  if (!spec.onSite) {
    warn(`"${name}" is marked site: false in export_site.mjs — on the published page use embed=<its own page> instead of sketch=${name}`)
    return null
  }
  return `${SITE.sketches}${SECTION_DIR[spec.kind]}/${name}/sketch.js`
}

function sketchPage(name) {
  const spec = SKETCHES[name]
  if (!spec) return ''
  return SITE_MODE
    ? `${SITE.sketches}${SECTION_DIR[spec.kind]}/${name}/`
    : `/?sketch=${name}`
}

/* ---- the import map ------------------------------------------------------
 * Dev points at node_modules so the dev server needs no network, as the rest
 * of this project does not. Site points at the CDN, pinned to the versions
 * installed here, which is what export_site.mjs does for the sketch pages. */
const version = pkg => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', pkg, 'package.json'), 'utf8')).version }
  catch { warn(`${pkg} is not installed; run npm install`); return null }
}
const THREE_V = version('three'), GUI_V = version('lil-gui')
const importMap = SITE_MODE
  ? {
      three: `https://cdn.jsdelivr.net/npm/three@${THREE_V}/build/three.module.js`,
      'three/addons/': `https://cdn.jsdelivr.net/npm/three@${THREE_V}/examples/jsm/`,
      'lil-gui': `https://cdn.jsdelivr.net/npm/lil-gui@${GUI_V}/dist/lil-gui.esm.min.js`,
    }
  : {
      three: '/node_modules/three/build/three.module.js',
      'three/addons/': '/node_modules/three/examples/jsm/',
      'lil-gui': '/node_modules/lil-gui/dist/lil-gui.esm.min.js',
    }

/* ======================================================================== *
 * markdown
 * ======================================================================== */

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const attr = s => esc(s).replace(/"/g, '&quot;')
const slug = s => String(s).toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60)

/** Inline markdown: code, strong, em, links, images, footnote references. */
function inline(text, notes) {
  // code spans first and kept aside, so nothing below rewrites what is inside them
  const spans = []
  let s = String(text).replace(/`([^`]+)`/g, (_, code) => `\u0000${spans.push(`<code>${esc(code)}</code>`) - 1}\u0000`)
  s = esc(s)
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => `<img src="${attr(src)}" alt="${attr(alt)}" loading="lazy">`)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => `<a href="${attr(href)}">${label}</a>`)
  s = s.replace(/\[\^([\w-]+)\]/g, (_, id) => {
    if (!notes) return ''
    const n = notes.cite(id)
    return n ? `<a class="noteref" id="ref-${n.id}" href="#note-${n.id}" title="note ${n.n}">${n.n}</a>` : ''
  })
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  s = s.replace(/(^|[\s(])_([^_\n]+)_/g, '$1<em>$2</em>')
  s = s.replace(/--/g, '&mdash;')
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => spans[+i])
}

/** Front matter: the `---` fenced key: value block at the top of a chapter. */
function frontMatter(src) {
  const meta = {}
  if (!/^---\r?\n/.test(src)) return { meta, body: src }
  const end = src.indexOf('\n---', 4)
  if (end < 0) return { meta, body: src }
  for (const line of src.slice(4, end).split(/\r?\n/)) {
    const m = /^([\w-]+):\s*(.*)$/.exec(line.trim())
    if (m) meta[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return { meta, body: src.slice(src.indexOf('\n', end + 1) + 1) }
}

/** The footnotes of one chapter, numbered in the order they are first cited. */
function makeNotes(definitions) {
  const used = new Map()
  return {
    cite(id) {
      if (!definitions.has(id)) { warn(`footnote [^${id}] has no definition`); return null }
      if (!used.has(id)) used.set(id, { id, n: used.size + 1, text: definitions.get(id) })
      return used.get(id)
    },
    /** The notes cited since the last call, as sidenote markup. */
    flush() {
      const out = [...used.values()].filter(n => !n.done)
      out.forEach(n => { n.done = true })
      return out.map(n =>
        `<div class="sidenote" id="note-${n.id}"><span class="n">${n.n}</span>${inline(n.text, null)}</div>`).join('\n')
    },
  }
}

/* ---- directives ----------------------------------------------------------
 * :::figure sketch=bouquet width=wide height=60vh autoplay=false
 * caption, inline markdown
 * :::
 */
function parseAttrs(line) {
  const attrs = {}
  for (const m of line.matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)'|([^\s]+))/g)) {
    attrs[m[1]] = m[2] ?? m[3] ?? m[4]
  }
  return attrs
}

let figureCount = 0
function figure(attrs, caption, chapter) {
  // processing=<name>: one of the ported sketches, which is an embed whose
  // address, title and shape come from thesis/processing/sketches.json. An
  // attribute written in the sheet still wins, so a caption can give a figure
  // a different title or a different shape without touching the registry.
  if (attrs.processing) {
    const spec = PROCESSING[attrs.processing]
    // No registry at all means the sketches have not been published yet, not
    // that this name is wrong. The figure is still pointed at where the sketch
    // will be, so that uploading the folder is the whole of the fix and the
    // writing does not have to be touched again. Before this, a figure in that
    // state was built with no source and no still: an empty frame with the
    // room showing through it, which looks exactly like nothing at all.
    if (!spec && !Object.keys(PROCESSING).length) {
      warn(`${chapter.slug}: there is no thesis/processing/sketches.json, so "${attrs.processing}"`
        + ' cannot be checked — the figure points at where the sketch would be')
    } else if (!spec) {
      warn(`${chapter.slug}: no Processing sketch called "${attrs.processing}" — the names are in thesis/processing/sketches.json`)
    } else if (spec.ready === false) {
      warn(`${chapter.slug}: "${attrs.processing}" does not run yet — ${spec.why ?? 'it is not finished'}`)
    }
    if (spec || !Object.keys(PROCESSING).length) {
      attrs = {
        id: `fig-${slug(attrs.processing)}`,
        ...(spec
          ? { title: spec.title, aspect: spec.aspect, does: spec.does ?? [] }
          : { title: attrs.processing }),
        ...attrs,
        embed: `${PROCESSING_AT}${attrs.processing}/`,
      }
    } else {
      // A name that is wrong: say so on the page, not only in the log, or it
      // is an empty frame again and nothing says why.
      attrs = { ...attrs, missing: `No sketch is called "${attrs.processing}".` }
    }
  }
  // A figure can be a module here and a finished page there. The Bouquet is the
  // case: in src/sketches it is a sketch, but it is published as a one-file page
  // of its own (tools/build_bouquet_page.py --site) and kept out of the sketch
  // export, so on the site the figure has to be that page in an iframe.
  // The id is taken before that swap, so a figure keeps the same id — the thing
  // it is linked, cited and named its poster by — in both modes.
  const named = attrs.sketch || attrs.title || ''
  if (SITE_MODE && attrs['site-embed']) { attrs = { ...attrs, embed: attrs['site-embed'] }; delete attrs.sketch }
  if (!SITE_MODE && attrs['dev-embed']) { attrs = { ...attrs, embed: attrs['dev-embed'] }; delete attrs.sketch }
  const kind = attrs.sketch ? 'sketch' : attrs.embed ? 'embed' : attrs.video ? 'video' : 'image'
  const name = attrs.sketch || ''
  chapter.figures++
  // Ids have to be unique on the page: they are what a figure is linked and
  // cited by, and what its poster is named after. A second figure of the same
  // sketch gets a number.
  let id = attrs.id || `fig-${slug(named || `${++figureCount}`)}`
  if (chapter.ids.has(id)) {
    let n = 2
    while (chapter.ids.has(`${id}-${n}`)) n++
    id = `${id}-${n}`
  }
  chapter.ids.add(id)
  const label = attrs.label ?? `Figure ${chapter.number ? chapter.number + '.' : ''}${chapter.figures}`
  {
    const at = addressOf(chapter.slug)
    SLOTS.push({
      ...at, chapter: chapter.number || chapter.slug, kind: 'figure', id,
      // what it shows now, in the words the markdown used
      shows: attrs.processing ? `processing=${attrs.processing}`
        : attrs.sketch || attrs.embed || attrs.video || attrs.image || '',
      title: attrs.title || attrs.label || '', caption: caption || '',
      width: attrs.width || 'wide', height: attrs.height || attrs.aspect || '',
    })
  }
  const title = attrs.title || (name ? name.replace(/-/g, ' ') : label)
  // column: inside the measure. wide: the measure and the gutter, and in book
  // mode both columns of its page. full: edge to edge, and a page of its own in
  // book mode. spread: the same, but a whole two-page spread in book mode.
  const width = {
    column: '',
    wide: 'wide fig--wide',
    full: 'full fig--full',
    spread: 'full fig--full fig--spread',
  }[attrs.width || 'wide'] ?? 'wide fig--wide'

  // The shape of the stage, as custom properties rather than as width and
  // height directly: the stylesheet reads them, so book mode can give a figure
  // the shape of a column, a page or a spread without fighting an inline style.
  const style = attrs.height
    ? `--fig-height:${esc(attrs.height)}`
    : `--fig-aspect:${esc(attrs.aspect || '16 / 10')}`

  const poster = attrs.poster || `${id}.jpg`
  const posterOnDisk = fs.existsSync(path.join(THESIS, 'posters', poster))
  if (!posterOnDisk && kind !== 'image') {
    warn(`${chapter.slug}: ${id} has no poster — start the figure on the dev server and press "poster" (looked for thesis/posters/${poster})`)
  }

  const data = { fig: kind, title }
  if (kind === 'sketch') {
    const module = sketchModule(name)
    if (!module) {
      // Nothing to run: keep the figure as its poster so the argument still reads.
      data.fig = 'image'
    } else {
      data.module = module
      const own = sketchPage(name)
      if (own) data.fullpage = own
    }
  }
  if (kind === 'embed') data.src = attrs.embed
  if (attrs.autoplay) data.autoplay = attrs.autoplay
  if (attrs.weight) data.weight = attrs.weight
  // What the sketch answers to, out of sketches.json: a click, a drag, a key.
  // The bar draws each one as an icon and keeps the words beside it clipped.
  if (Array.isArray(attrs.does) && attrs.does.length) data.does = JSON.stringify(attrs.does)
  if (attrs.params) data.params = attrs.params
  // Which side of the spine the writing asked this figure for, from the
  // Window column of the sheet. Only the book can honour it -- the scrolling
  // column has no spine -- and lib/book.js reads it off the element.
  if (attrs.opening === 'left' || attrs.opening === 'right') data.opening = attrs.opening
  // And, when it came from the windows tab rather than from the prose: that
  // it is one of the chapter's listed windows, and which opening it asked
  // for by number. lib/book.js fills the openings from these in order.
  if (attrs.listed) data.listed = '1'
  if (attrs.nth) data.nth = attrs.nth
  const dataAttrs = Object.entries(data).map(([k, v]) => ` data-${k}="${attr(v)}"`).join('')

  const inner = []
  if (posterOnDisk) inner.push(`      <img class="fig-poster" src="${SITE.figures}${attr(poster)}" alt="${attr(title)}">`)
  if (kind === 'video') {
    inner.push(`      <video src="${attr(attrs.video)}" controls playsinline preload="none" poster="${posterOnDisk ? SITE.figures + attr(poster) : ''}"></video>`)
  }
  if (data.fig === 'sketch') {
    inner.push(`      <div class="fig-fallback">This figure is drawn with WebGL, which this browser is not offering. The still above is what it looks like.</div>`)
  }
  // A figure that could not be given anything to show says so where it is,
  // rather than standing as an empty frame with the room showing through it.
  if (attrs.missing) {
    inner.push(`      <div class="fig-fallback fig-missing">${esc(attrs.missing)}</div>`)
  }

  const live = SITE_MODE && data.fullpage ? `https://writingcodetoplaydolls.github.io${data.fullpage}` : ''
  // A figure with no still cannot print as a picture. It is marked so that on
  // paper the empty frame is dropped and the caption stands on its own, rather
  // than printing a hairline box with nothing in it.
  const noPoster = posterOnDisk ? '' : ' fig--noposter'
  return `<figure id="${attr(id)}" class="${width}${noPoster}"${dataAttrs}>
    <div class="fig-stage" style="${style}">
${inner.join('\n')}
    </div>
    <figcaption><span class="label">${esc(label)}</span>${caption ? inline(caption, null) : (attrs.title ? esc(attrs.title) : '')}<a class="permalink" href="#${attr(id)}" title="a link to this figure">#</a>${live ? `<span class="liveat">${esc(live)}</span>` : ''}</figcaption>
  </figure>`
}

/* An opening in the page with nothing in it: the reader sees the room behind,
 * and the floating skin figure may come and stand in it. Written as
 *   :::window width=wide aspect="16 / 9"
 *   An optional caption.
 *   :::
 * It is marked up as a figure because it is the same opening a figure makes —
 * the same widths, the same plate behaviour in book mode — but it carries no
 * label and is not counted among the figures.
 *
 * With no width it is a float and the writing runs beside it: `side=left` puts
 * it on the other edge. A width makes it a block, for the opening that has to
 * be a place rather than a window. */
let windowCount = 0
function windowBlock(attrs, caption, chapter) {
  const id = attrs.id || `win-${++windowCount}`
  // One of the windows tab's own, and which opening it asked for. A hold is
  // the list saying an opening is to stay empty: it is not drawn anywhere,
  // and in the book lib/book.js takes the opening it claims and leaves the
  // room standing in it.
  const hold = attrs.hold ? ' win--hold' : ''
  const mine = (attrs.listed ? ' data-listed="1"' : '')
    + (attrs.nth ? ` data-nth="${attr(attrs.nth)}"` : '')
    + (attrs.hold ? ' data-hold="1" hidden aria-hidden="true"' : '')
  if (!attrs.hold) {
    const at = addressOf(chapter?.slug ?? '')
    SLOTS.push({
      ...at, chapter: chapter?.number || chapter?.slug || '', kind: 'window', id,
      shows: '', title: attrs.title || '', caption: caption || '',
      width: attrs.width || 'column', height: attrs.height || attrs.aspect || '',
    })
  }
  const width = {
    column: '',
    wide: 'wide fig--wide',
    full: 'full fig--full',
    spread: 'full fig--full fig--spread',
  }[attrs.width || 'column'] ?? ''
  // The aperture is 60 by 60 mm — a twin-lens reflex frame, in real units, so
  // it is that size on paper and near enough on screen. An explicit size still
  // wins, for the one that has to be a place rather than a window.
  const style = attrs.height ? `--fig-height:${esc(attrs.height)}`
    : attrs.aspect ? `--fig-aspect:${esc(attrs.aspect)}`
    : attrs.size ? `--win-size:${esc(attrs.size)}` : ''
  const side = attrs.side === 'left' ? ' win--left' : ''

  // Which side of the spine this opening asked for, in the book. Not `side`,
  // which is where it stands in the margin of the scrolling column: the two
  // are different questions and a reader may be looking at either layout.
  const opening = attrs.opening === 'left' || attrs.opening === 'right'
    ? ` data-opening="${attr(attrs.opening)}"` : ''
  return `<figure id="${attr(id)}" class="window ${width}${side}${hold}" data-fig="window"${opening}${mine} data-title="${attr(attrs.title || 'a window')}">
    <div class="fig-stage" style="${style}"></div>
${caption ? `    <figcaption>${inline(caption, null)}</figcaption>` : ''}
  </figure>`
}

/* ---- the chapter's own windows -------------------------------------------
 * The windows tab (see thesis/sheet.mjs), rendered as figures at the end of
 * the chapter.
 *
 * In the flow and not hidden away: the scrolling column has no openings to
 * put them in, and a figure a reader cannot reach because the book is off is
 * worse than one at the foot of the chapter. In book mode lib/book.js takes
 * them out of the column and fills the openings with them, in this order.
 */
let WINDOWS = null
function windowList(chapter) {
  if (!WINDOWS) {
    const f = path.join(GENERATED, 'windows.json')
    WINDOWS = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}
  }
  if (bare(chapter)) return ''        // the threshold takes nothing from the list
  const key = String(chapter.number ?? '').trim()
  const list = WINDOWS[key] ?? WINDOWS[chapter.slug] ?? WINDOWS[chapter.title] ?? []
  if (!list.length) return ''
  const blocks = list.map(w => {
    // A row that asked for an opening with nothing in it. It is written as a
    // :::window, which is that opening exactly, and marked as one of the
    // list's so lib/book.js deals it out with the rest -- it claims the
    // opening its number says, and the room is what shows through. In the
    // scrolling column, which has no openings to claim, it is not drawn.
    if (w.empty) {
      return [':::window listed=yes hold=yes', w.nth ? `nth=${w.nth}` : '',
        w.side ? `opening=${w.side}` : ''].filter(Boolean).join(' ') + String.fromCharCode(10) + ':::'
    }
    const words = String(w.interactive ?? '').trim().split(' ').filter(Boolean)
    if (!words.length) return ''
    const [head, ...rest] = words
    const attrs = [
      head.includes('=') ? head : `processing=${head}`,
      ...rest,
      'listed=yes',
      w.side ? `opening=${w.side}` : '',
      w.nth ? `nth=${w.nth}` : '',
    ].filter(Boolean).join(' ')
    return [`:::figure ${attrs}`, ...(w.caption ? [w.caption] : []), ':::'].join(String.fromCharCode(10))
  }).filter(Boolean).join(String.fromCharCode(10, 10))
  return blocks ? String.fromCharCode(10) + render(blocks, chapter) : ''
}


const ASIDE_KINDS = { aside: '', note: '', method: 'method', caution: 'caution' }

/** Markdown → HTML for one chapter. */
function render(body, chapter) {
  // footnote definitions are pulled out first: they may be written anywhere
  const definitions = new Map()
  const lines = []
  let pending = null
  for (const raw of body.split(/\r?\n/)) {
    const def = /^\[\^([\w-]+)\]:\s*(.*)$/.exec(raw)
    if (def) { pending = def[1]; definitions.set(def[1], def[2]); continue }
    if (pending && /^\s+\S/.test(raw)) { definitions.set(pending, definitions.get(pending) + ' ' + raw.trim()); continue }
    pending = null
    lines.push(raw)
  }
  const notes = makeNotes(definitions)

  const out = []
  let para = [], list = null, listTag = 'ul', quote = null, table = null
  let fence = null, fenceLang = '', fenceLines = []
  let block = null, blockLines = []

  const flushPara = () => {
    if (!para.length) return
    out.push(`<p>${inline(para.join(' '), notes)}</p>`)
    para = []
    const sn = notes.flush()
    if (sn) out.push(sn)
  }
  const flushList = () => {
    if (!list) return
    out.push(`<${listTag}>${list.map(i => `<li>${inline(i, notes)}</li>`).join('')}</${listTag}>`)
    list = null
    const sn = notes.flush()
    if (sn) out.push(sn)
  }
  const flushQuote = () => {
    if (!quote) return
    const cite = quote.cite ? `<cite>${inline(quote.cite, notes)}</cite>` : ''
    out.push(`<blockquote><p>${inline(quote.lines.join(' '), notes)}</p>${cite}</blockquote>`)
    quote = null
  }
  const flushTable = () => {
    if (!table) return
    const [head, ...rows] = table
    out.push(`<div class="tablewrap"><table><thead><tr>${head.map(c => `<th>${inline(c, notes)}</th>`).join('')}</tr></thead>` +
      `<tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c, notes)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)
    table = null
  }
  const flushAll = () => { flushPara(); flushList(); flushQuote(); flushTable() }
  // Closing a directive block. It is a function because a block that is
  // never closed is closed here anyway, at the end of the chapter: these
  // are typed into a spreadsheet cell now, and a forgotten line of three
  // colons used to swallow everything written after it.
  const closeBlock = () => {
    if (!block) return
    // A page break. Nothing is drawn: it is an empty marker that book mode
    // starts a new page at, and that print breaks the sheet of paper at. In
    // the scrolling column it has no height and does nothing, because there
    // are no pages there to break.
    // custom=yes: the writing on the page this break begins was made for that
    // page. Nothing acts on it yet; it is carried so that whatever does can.
    if (block.name === 'newpage') {
      const custom = block.attrs?.custom && block.attrs.custom !== 'no' ? ' data-custom' : ''
      out.push(`<div class="newpage"${custom} aria-hidden="true"></div>`)
    }
    else if (block.name === 'figure') out.push(figure(block.attrs, blockLines.join(' ').trim(), chapter))
    else if (block.name === 'window') out.push(windowBlock(block.attrs, blockLines.join(' ').trim(), chapter))
    // An inset quotation: the same shape as an epigraph, but it is furniture
    // rather than part of the argument, so book mode may lift it out of the
    // column and stand it in the box reserved on the page.
    else if (block.name === 'pullquote') {
      const [text, ...rest] = blockLines.join('\n').split(/^--\s*/m)
      out.push(`<aside class="pullquote"><p>${inline(text.trim(), notes)}</p>` +
        `${rest.length ? `<cite>${inline(rest.join(' ').trim(), notes)}</cite>` : ''}</aside>`)
    }
    else if (block.name === 'epigraph') {
      const [text, ...rest] = blockLines.join('\n').split(/^--\s*/m)
      out.push(`<div class="epigraph"><p>${inline(text.trim(), notes)}</p>${rest.length ? `<cite>${inline(rest.join(' ').trim(), notes)}</cite>` : ''}</div>`)
    } else {
      const cls = ASIDE_KINDS[block.name] ?? ''
      const title = block.attrs.title || (block.name === 'aside' ? '' : block.name)
      out.push(`<div class="aside ${cls}">${title ? `<span class="aside-title">${esc(title)}</span>` : ''}` +
        `${render(blockLines.join('\n'), chapter)}</div>`)
    }
    block = null; blockLines = []
  }
  const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '')

    // fenced code, verbatim
    if (fence) {
      if (line.trim().startsWith('```')) {
        const name = fenceLang.includes(':') ? fenceLang.split(':').slice(1).join(':') : ''
        out.push(`<div class="codeblock">${name ? `<span class="filename">${esc(name)}</span>` : ''}` +
          `<pre><code class="lang-${esc((fenceLang.split(':')[0] || 'text').trim())}">${esc(fenceLines.join('\n'))}</code></pre></div>`)
        fence = null; fenceLines = []
      } else fenceLines.push(raw)
      continue
    }
    if (line.trim().startsWith('```')) { flushAll(); fence = true; fenceLang = line.trim().slice(3).trim(); continue }

    // a directive block, ended by a line of three colons
    if (block) {
      if (line.trim() === ':::') { closeBlock(); continue }
      blockLines.push(raw)
      continue
    }
    // a line of three colons with no block open: a closer for a block that
    // was already closed, which is nothing rather than a paragraph of colons
    if (line.trim() === ':::') continue
    const open = /^:::\s*([\w-]+)(.*)$/.exec(line.trim())
    if (open) {
      flushAll()
      block = { name: open[1], attrs: parseAttrs(open[2]) }
      // ":::newpage" closes itself: there is nothing to put inside a page
      // break, and a page number typed in the sheet should not need a line of
      // three colons under it to mean anything.
      if (block.name === 'newpage') { closeBlock(); continue }
      if (!(block.name === 'figure' || block.name === 'window' || block.name === 'epigraph'
        || block.name === 'pullquote' || block.name in ASIDE_KINDS)) {
        warn(`${chapter.slug}: unknown block ":::${block.name}" — treated as an aside`)
      }
      continue
    }

    // headings, with an optional {#id}
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) {
      flushAll()
      const level = h[1].length
      let text = h[2]
      let id = ''
      const custom = /\{#([\w-]+)\}\s*$/.exec(text)
      if (custom) { id = custom[1]; text = text.slice(0, custom.index).trim() }
      id ||= slug(text)
      const anchor = level <= 3 ? `<a class="anchor" href="#${id}" aria-label="link to this section">#</a>` : ''
      // data-short is the heading without its anchor mark, for the contents
      // rail and the running head, which read the text and not the markup
      out.push(`<h${level} id="${attr(id)}" data-short="${attr(text.replace(/[*`_]/g, ''))}">${anchor}${inline(text, notes)}</h${level}>`)
      if (level === 2) chapter.sections.push({ id, text })
      // the address of a slot is the section it is in: see addressOf
      if (level === 2 || level === 3) heading = { id, text: text.replace(/[*`_]/g, '') }
      continue
    }

    if (/^(\*{3,}|-{3,}|_{3,})$/.test(line.trim())) { flushAll(); out.push('<hr>'); continue }

    // blockquote, with an em-dash attribution line as its cite
    const q = /^>\s?(.*)$/.exec(line)
    if (q) {
      flushPara(); flushList(); flushTable()
      quote ??= { lines: [], cite: '' }
      const who = /^--\s*(.*)$/.exec(q[1].trim())
      if (who) quote.cite = who[1]
      else if (q[1].trim()) quote.lines.push(q[1].trim())
      continue
    }
    if (quote && !line.trim()) { flushQuote(); continue }

    if (/^\|/.test(line.trim())) {
      flushPara(); flushList(); flushQuote()
      if (/^:?-{2,}/.test(cells(line)[0])) continue       // the ---|--- rule under a header row
      ;(table ??= []).push(cells(line))
      continue
    }

    const bullet = /^\s*[-*]\s+(.*)$/.exec(line)
    // A numbered list only where a paragraph is not already running, or every
    // sentence that happens to wrap onto a line beginning "2026. Two figures…"
    // becomes a list item.
    const number = para.length ? null : /^\s*\d{1,3}[.)]\s+(.*)$/.exec(line)
    if (bullet || number) {
      flushPara(); flushQuote(); flushTable()
      const tag = bullet ? 'ul' : 'ol'
      if (list && tag !== listTag) flushList()
      listTag = tag
      ;(list ??= []).push((bullet || number)[1])
      continue
    }

    if (!line.trim()) { flushAll(); continue }
    if (list) { list[list.length - 1] += ' ' + line.trim(); continue }   // a wrapped bullet
    flushTable()
    para.push(line.trim())
  }
  flushAll()
  if (block) {
    warn(`${chapter.slug}: a ":::${block.name}" block was never closed — add a line of three colons after it`)
    // The caption is what was written under the directive, up to the first
    // blank line; everything after that was meant to be the chapter and is
    // rendered as such, rather than disappearing into a caption.
    const gap = blockLines.findIndex(l => !l.trim())
    const rest = gap >= 0 ? blockLines.slice(gap + 1) : []
    if (gap >= 0) blockLines = blockLines.slice(0, gap)
    closeBlock()
    if (rest.some(l => l.trim())) out.push(render(rest.join('\n'), chapter))
  }
  if (fence) warn(`${chapter.slug}: a code fence was never closed`)

  // any note cited but never flushed (inside a heading, say)
  const left = notes.flush()
  if (left) out.push(left)
  return out.join('\n')
}

/* ======================================================================== *
 * pages
 * ======================================================================== */

// variant and base default to this build's, so a chapter page needs no
// argument. The chooser is not a version of the document -- it is the page
// that offers them -- so it passes variant: '' and its own base, and does not
// change depending on which version was built last.
const head = (title, { description = '', variant = VARIANT, base = BASE, places = PLACES, her = HER_SHAPES[0] } = {}) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(title)}</title>
  ${description ? `<meta name="description" content="${attr(description)}">` : ''}
  <meta name="author" content="${attr(doc.author)}">
  <link rel="stylesheet" href="${SITE.lib}thesis.css">
  <link rel="stylesheet" href="${SITE.lib}book.css">
  ${variant ? `<link rel="stylesheet" href="${SITE.variants}${variant}.css">` : ''}
  <script type="importmap">
  { "imports": ${JSON.stringify(importMap, null, 6).replace(/\n/g, '\n  ')} }
  </script>
  <script type="application/json" id="thesis-config">${JSON.stringify({
    base,
    world: (() => {
      const w = { assets: ASSETS, ...(doc.world ?? {}) }
      if (w.module) w.module = inPublic(w.module)
      // which of her two cycles this page's window is cut for; the body module
      // reads it and loads that payload. Left out for the first shape, which
      // is whatever the module loads on its own.
      if (her?.payload) w.payload = her.payload
      return w
    })(),
    places,
  })}</script>
  <script>
    /* the page's own opacity over the room, before the first paint */
    try { var a = localStorage.getItem('thesis-page-alpha'); if (a) document.documentElement.style.setProperty('--page-alpha', a) } catch (e) {}
  </script>
</head>`

/* ---- the standing window ------------------------------------------------
 * One opening on every page that the writing did not have to ask for, so there
 * is always somewhere the figure behind the pages can be seen rather than only
 * guessed at through the sheet. It is the same thing a `:::window` makes, and
 * lib/windows.js cuts it and offers it to her by the same rule -- the class is
 * what it reads. It carries nothing and says nothing, so it is hidden from a
 * screen reader; the room is already aria-hidden.
 *
 * `"standing": false` in the world block takes it away again, which leaves her
 * to whatever windows the writing cuts, and to her place when it cuts none. */
const STANDING = doc.world?.standing !== false

/* The window turns chapter by chapter, because the figure does. She holds
 * seated asanas in one payload and standing ones in another, and they are not
 * the same shape: the seated body measures about 1.0 m and is as wide as it is
 * tall, the standing one 2.05 m with an arm overhead. A square that suits the
 * first wastes most of its area on the second. So the opening alternates with
 * the chapters -- one shape to a page, never two windows on a page, because
 * she holds one window and the other would stand empty for as long as the page
 * was open. The payload goes through the world block into the body module.
 *
 * It is emitted inside .page, not beside it, so that the page's grid can place
 * it: fixed in the gutter while there is a gutter, and a block in the measure
 * once there is not. See figure.window.her in lib/thesis.css. */
const HER_SHAPES = [
  { name: 'seated',   aspect: '1 / 1', payload: null },
  { name: 'standing', aspect: '2 / 3', payload: 'skin-data-standing.bin' },
]
const herShape = i => HER_SHAPES[((i % HER_SHAPES.length) + HER_SHAPES.length) % HER_SHAPES.length]

const standingWindow = (shape = HER_SHAPES[0]) => STANDING
  ? `  <figure class="window her her--${shape.name}" data-fig="window" data-title="the room">
    <div class="fig-stage" style="--fig-aspect:${shape.aspect}" aria-hidden="true"></div>
  </figure>
`
  : ''

const railHtml = (chapters, current) => `<nav class="rail" aria-label="Contents">
  <button class="rail-close" aria-label="close contents">&times;</button>
  <h2>${esc(doc.shortTitle || doc.title)}</h2>
  <div class="nav-host" data-navigator></div>
  <ol>
    <li><a href="${BASE}"${current === 'index' ? ' class="here"' : ''}>Contents</a></li>
${chapters.map(c => `    <li><a href="${BASE}${c.slug}.html"${c.slug === current ? ' class="here"' : ''}>` +
    `${c.number ? `<span class="num">${esc(c.number)}</span>` : ''}${esc(c.title)}</a></li>`).join('\n')}
  </ol>
  <h2>This chapter</h2>
  <div data-sections></div>
</nav>`

/* The top bar, minus whatever a page has no use for. A page outside the
 * document has no contents to open, no spread to turn into and no reading to
 * be a fraction of; it still stands over the room, so the room's controls
 * stay. Every flag defaults to true, so the document's own pages are
 * unchanged. */
const topbar = (where, extra = '', { rail = true, mode = true, print = true, bar = true, room = true, tune = true } = {}) => `<header class="topbar">
  ${rail ? '<button data-rail-open aria-label="contents">&#9776; contents</button>' : ''}
  <div class="where"><b>${esc(where)}</b> <span class="section"></span></div>
  <span class="spacer"></span>
  ${extra}
  ${mode ? '<button data-mode-toggle>book</button>' : ''}
  ${room ? `<label class="alpha" title="how light the room behind the page is: a floor and her shadow appear partway up">room<input type="range" min="0" max="4" step="1" data-room aria-label="how light the room is"><output data-out="room"></output></label>
  <label class="alpha" title="how solid the page is over the room behind it">page<input type="range" min="0.25" max="1" step="0.01" data-page-alpha aria-label="page opacity"></label>
  <button data-still aria-pressed="false" title="hold the room behind the page still">stop the room</button>` : ''}
  ${print ? `<button onclick="window.print()" title="print, or save as PDF: every figure prints as its still with its address">print</button>` : ''}
  ${bar ? '<div class="progress"></div>' : ''}
</header>
${tune ? panel : ''}`

/* The tuning panel: an instrument for setting her up, not a feature of the
   document. No build writes it out unless it is asked for with --tune, so
   ?tune has nothing to turn on in an ordinary build. The reader's own control,
   how solid the page is, stays in the top bar, where it never depended on any
   of this.

   <details> rather than a button and a class, so the open state, the keyboard
   and the screen reader all come with it. */
const panelHtml = `<details class="panel" data-panel>
  <summary title="the room behind the page, and her">
    <span class="panel-dot" data-her-dot aria-hidden="true"></span>
    <span class="panel-name">her</span>
    <span class="panel-read" data-her-read></span>
  </summary>
  <div class="panel-body">
    <div class="panel-her">
      <h3>where she is</h3>
      <div class="panel-row" role="group" aria-label="where she is">
        <button data-her="watch" title="keep her at a window, watching you read">at a window</button>
        <button data-her="auto" title="let her come and go as she does">let her be</button>
        <button data-her="away" title="leave her to the room">away</button>
      </div>
      <div class="panel-row" role="group" aria-label="how much of her a window frames">
        <button data-crop="head" title="her head in the window: the portrait the frame is for">head</button>
        <button data-crop="bust" title="waist up">bust</button>
        <button data-crop="figure" title="all of her, which puts her a long way off">whole</button>
      </div>
      <label title="how much of the window she fills">fills<input type="range" min="0.3" max="1" step="0.01" data-her-fill aria-label="how much of the window she fills"><output data-out="fill"></output></label>
      <label title="where the mist begins: low and she is a rumour behind the page">presence<input type="range" min="0" max="1" step="0.02" data-her-presence aria-label="how far back the mist begins"><output data-out="presence"></output></label>
      <div class="panel-row">
        <button data-her="next" title="move her to the next window on this page">next window</button>
        <button data-her="play" title="stop the room moving">pause</button>
      </div>
      <details class="panel-sub" data-skin hidden>
        <summary>her surface</summary>
        <p class="panel-note" data-skin-note hidden>Nowhere here to see her: scroll to a window this panel is not covering.</p>
        <div data-skin-controls></div>
      </details>
    </div>
    <h3>the page over her</h3>
    <label title="how solid the page is over the room behind it">page<input type="range" min="0.25" max="1" step="0.01" data-page-alpha aria-label="page opacity"><output data-out="alpha"></output></label>
    <div class="panel-row panel-keep">
      <button data-her="copy" title="the world block for thesis.json, with everything you have changed">copy settings</button>
    </div>
  </div>
</details>`

// No build carries it unless it is asked for: `node thesis/build.mjs --tune`.
// It is an instrument for setting her up, and the rest of the time it is not
// part of the document, in the preview any more than on the site.
const panel = TUNE_MODE ? panelHtml : ''

const foot = `<script type="module">
  import { startReader } from '${SITE.lib}reader.js'
  startReader()
</script>
</body>
</html>
`

/* The threshold, now that its words are in the sheet: chapter 0, the page a
 * reader arrives on before the document. It is one of the chapters -- it is in
 * the contents, it turns to the next -- and it is set the way the page outside
 * the book was set: bare. Nothing is dealt into it. No opening on the spread,
 * so both pages are writing; no window from the windows tab; and a figure
 * written into it sets in the column where it was written rather than being
 * taken away into an opening. The room is behind it as it is behind every
 * other page, and her standing window is cut in it, which is what the
 * threshold has had all along. What it does not have is something arriving in
 * a hole each time the reader turns. */
const bare = chapter => String(chapter?.number ?? '').trim() === '0'

/* What a page holds, as against what is built around it. The threshold is one
 * of the chapters and a page of its own at the same time, and a reader meets
 * the same words either way, so both are written from here: the head, her
 * window, and the writing. They cannot drift apart because there is only one
 * of them.
 *
 * A bare chapter is set the way the page outside the document was set. No
 * "Chapter 0" over the title, because the threshold is not numbered where a
 * reader arrives at it, and her window after the writing rather than before
 * it. */
function pageInside(chapter, her = HER_SHAPES[0]) {
  const kicker = bare(chapter)
    ? chapter.kicker
    : chapter.number ? `Chapter ${chapter.number}` : chapter.kicker
  const top = `  <div class="chapter-head">
    ${kicker ? `<div class="kicker">${esc(kicker)}</div>` : ''}
    <h1>${esc(chapter.title)}</h1>
    ${chapter.subtitle ? `<p class="subtitle">${esc(chapter.subtitle)}</p>` : ''}
    ${chapter.abstract ? `<p class="abstract">${inline(chapter.abstract, null)}</p>` : ''}
  </div>`
  const win = standingWindow(her)
  return bare(chapter)
    ? [top, chapter.html, win].join('\n')
    : [top, win, chapter.html].join('\n')
}

function chapterPage(chapter, chapters, i) {
  const prev = chapters[i - 1], next = chapters[i + 1]
  const nav = `<nav class="chapter-nav">
  ${prev ? `<a class="prev" href="${BASE}${prev.slug}.html"><span>previous</span>${esc(prev.title)}</a>` : ''}
  ${next ? `<a class="next" href="${BASE}${next.slug}.html"><span>next</span>${esc(next.title)}</a>` : ''}
</nav>`
  const her = herShape(i)
  return `${head(`${chapter.title} — ${doc.title}`, { description: chapter.abstract, her })}
<body class="chapter${bare(chapter) ? ' bare' : ''}" data-mode="${SITE_MODE ? 'site' : 'dev'}">
${topbar(chapter.title)}
${railHtml(chapters, chapter.slug)}
<main class="sheetbox">
  <div class="sheet"></div>
  <div class="page">
${pageInside(chapter, her)}
${nav}
  </div>
</main>
<div class="book-shell" aria-label="the chapter as a two-page spread"></div>
${foot}`
}

/* ---- the threshold -------------------------------------------------------
 * The page between the way in and the document, and not part of it: a reader
 * who follows the Maximalist Assemblage link arrives here, and goes on to the
 * dissertation from this page.
 *
 * Outside the document, not outside the book. No rail, because it has no
 * contents to offer; no progress bar, because it is no fraction of a
 * reading; no print button; no room controls, and no tuning panel, whose
 * collapsed state is the chip in the corner. The room itself stays -- it
 * runs behind this page as it does behind every other, and the standing
 * window is cut in it -- but a reader meets it here rather than tunes it.
 *
 * It opens as a spread, though, like everything else she wrote: the body
 * carries `chapter`, which is what lib/reader.js reads before it makes one
 * at all, and the shell it fills is at the foot of the page. The toggle
 * comes back with it, because a reader whose last choice was the scroll
 * would otherwise have no way back to the spread from a page that has no
 * rail to offer them one.
 *
 * Not `bare` on the body, which is the one thing here that is not about
 * what the page lacks: openingless() in lib/book.js reads it, and a spread
 * that is openingless deals no window on its pages and drops the standing
 * one the column was carrying, because in a book she is the opening. Bare
 * would leave this page two columns of writing and nowhere to look into --
 * the room would be running behind a reader who never sees it. So the
 * spread here is dealt as a chapter's is, and she is on every turn of it.
 * The page is still built from a bare chapter: no "Chapter 0" over the
 * title, and the window after the writing rather than before it, which is
 * where the scroll wants it and what the spread ignores anyway.
 *
 * Its words are hers and live in thesis/threshold.md, which this renders and
 * nothing else. Written by every version build and the same each time, which
 * is what makes writing it more than once safe.
 */
function thresholdPage(chapter, her = HER_SHAPES[0]) {
  const title = chapter.title || 'A Threshold'
  return `${head(`${title} — ${doc.title}`, {
    description: chapter.abstract || '',
    base: SITE.threshold,
    places: [],                  // it is the way in, and in no reading order
    her,
  })}
<body class="threshold chapter" data-mode="${SITE_MODE ? 'site' : 'dev'}">
${topbar(title, '', { rail: false, print: false, bar: false, room: false, tune: false })}
<main class="sheetbox">
  <div class="sheet"></div>
  <div class="page">
${pageInside(chapter, her)}
  <nav class="chapter-nav">
    <a class="next" href="${BASE}"><span>next</span>${esc(doc.title)}</a>
  </nav>
  </div>
</main>
<div class="book-shell" aria-label="the threshold as a two-page spread"></div>
${foot}`
}

function indexPage(chapters) {
  const list = chapters.map(c => `    <li>
      <a class="ch" href="${BASE}${c.slug}.html">${c.number ? `<span class="num">${esc(c.number)}</span>` : ''}${esc(c.title)}</a>
      ${c.abstract ? `<p class="blurb">${inline(c.abstract, null)}</p>` : ''}
      <div class="figs">${c.figures ? `${c.figures} figure${c.figures === 1 ? '' : 's'}` : 'no figures'}${c.sections.length ? ` · ${c.sections.length} section${c.sections.length === 1 ? '' : 's'}` : ''}</div>
    </li>`).join('\n')

  return `${head(doc.title, { description: doc.abstract })}
<body class="front" data-mode="${SITE_MODE ? 'site' : 'dev'}">
${topbar(doc.shortTitle || doc.title)}
${railHtml(chapters, 'index')}
<main class="sheetbox">
  <div class="sheet"></div>
  <div class="page">
  <div class="titlepage">
    <div class="kicker">${esc(doc.kicker || '')}</div>
    <h1>${esc(doc.title)}</h1>
    ${doc.subtitle ? `<p class="subtitle">${esc(doc.subtitle)}</p>` : ''}
    <p class="byline">${esc(doc.author)}${doc.affiliation ? `<br>${esc(doc.affiliation)}` : ''}${PINNED ? `<br>${esc(PINNED)}` : ''}</p>
  </div>
${standingWindow()}
  ${doc.abstract ? `<p class="lead">${inline(doc.abstract, null)}</p>` : ''}
  ${doc.howToRead ? `<div class="aside"><span class="aside-title">How to read this</span>${render(doc.howToRead, { slug: 'index', sections: [], figures: 0, ids: new Set() })}</div>` : ''}
  <h2 id="contents">Contents</h2>
  <div class="nav-host nav-host--large" data-navigator></div>
  <p class="nav-key">One circle to a place. The disc at a centre is a place you have read; the lens between two circles fills once you have read both. Click a centre to go there.</p>
  <ol class="toc-list">
${list}
  </ol>
  <p class="colophon">${esc(doc.colophon || '')}</p>
  </div>
</main>
<div class="book-shell" aria-label="the chapter as a two-page spread"></div>
${foot}`
}

/* ======================================================================== *
 * run
 * ======================================================================== */

const chapters = []
for (const entry of doc.chapters) {
  const file = path.join(CHAPTER_DIR, entry.file)
  if (!fs.existsSync(file)) { warn(`${path.basename(CHAPTER_DIR)}/${entry.file} is missing`); continue }
  const { meta, body } = frontMatter(fs.readFileSync(file, 'utf8'))
  const chapter = {
    ...meta, ...entry,
    slug: entry.slug || meta.slug || slug(meta.title || entry.file.replace(/\.md$/, '')),
    title: entry.title || meta.title || entry.file,
    number: entry.number ?? meta.number ?? '',
    abstract: entry.abstract || meta.abstract || '',
    kicker: meta.kicker || '',
    sections: [], figures: 0, ids: new Set(),
  }
  heading = null
  slotNo = new Map()
  chapter.html = render(body, chapter)
  chapter.html += windowList(chapter)
  chapters.push(chapter)
}

// Every place in the document, in reading order: the contents page is the
// first cell, and each section of each chapter is another. lib/navigator.js
// lays them on the lattice.
PLACES = [
  { id: 'index', title: 'Contents', url: BASE },
  ...chapters.flatMap(c => c.sections.map(sec => ({
    id: `${c.slug}#${sec.id}`,
    title: sec.text.replace(/[*`_]/g, ''),
    url: `${BASE}${c.slug}.html#${sec.id}`,
    chapter: c.slug,
  }))),
]

fs.mkdirSync(OUT, { recursive: true })
for (const [i, chapter] of chapters.entries()) {
  fs.writeFileSync(path.join(OUT, chapter.slug + '.html'), chapterPage(chapter, chapters, i))
}
fs.writeFileSync(path.join(OUT, 'index.html'), indexPage(chapters))

/* The threshold page is chapter 0 over again: the same words at a URL of its
 * own, so that a reader arrives there before the contents and the spread
 * rather than through them. Where there is no chapter 0, the file this page
 * used to be written from still serves, so taking the row out of the sheet
 * does not take the way in with it. */
const zeroAt = chapters.findIndex(c => bare(c))
// She stands on the threshold. The shapes alternate down the chapters so that
// no two openings in a row are cut alike, but this page is not in that run --
// it is one page a reader meets before the document, with one opening in it,
// and which shape it got depended on where chapter 0 happened to fall in the
// list. Standing, then, and the same every build.
const DOORWAY = HER_SHAPES.find(s => s.name === 'standing') || HER_SHAPES[0]
const THRESHOLD_SRC = path.join(THESIS, 'threshold.md')
let door = null
if (zeroAt >= 0) {
  door = { chapter: chapters[zeroAt], her: DOORWAY, from: `chapter 0, ${chapters[zeroAt].slug}.html` }
} else if (fs.existsSync(THRESHOLD_SRC)) {
  const { meta, body } = frontMatter(fs.readFileSync(THRESHOLD_SRC, 'utf8'))
  const page = { slug: 'threshold', sections: [], figures: 0, ids: new Set() }
  heading = null
  slotNo = new Map()
  const html = render(body, page)
  door = {
    chapter: { ...meta, number: '0', title: meta.title || 'A Threshold', html },
    her: DOORWAY,
    from: 'thesis/threshold.md',
  }
}
if (door) {
  fs.mkdirSync(path.dirname(OUT_THRESHOLD), { recursive: true })
  fs.writeFileSync(OUT_THRESHOLD, thresholdPage(door.chapter, door.her))
  console.log(`  ${path.relative(ROOT, OUT_THRESHOLD).split(path.sep).join('/')}  ${door.chapter.title}`
    + `  from ${door.from}`)
}

// the engine
fs.mkdirSync(OUT_LIB, { recursive: true })
for (const f of fs.readdirSync(path.join(THESIS, 'lib'))) {
  fs.copyFileSync(path.join(THESIS, 'lib', f), path.join(OUT_LIB, f))
}

// the posters, which are figures and live with them
const posters = fs.existsSync(path.join(THESIS, 'posters'))
  ? fs.readdirSync(path.join(THESIS, 'posters')).filter(f => /\.(jpe?g|png|webp|avif)$/i.test(f))
  : []
if (posters.length) {
  fs.mkdirSync(OUT_FIGS, { recursive: true })
  for (const f of posters) fs.copyFileSync(path.join(THESIS, 'posters', f), path.join(OUT_FIGS, f))
}

// the Processing sketches: whole folders, copied verbatim, each its own page
let processingFiles = 0
if (fs.existsSync(PROCESSING_DIR)) {
  const copy = (from, to) => {
    fs.mkdirSync(to, { recursive: true })
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue
      const a = path.join(from, e.name), b = path.join(to, e.name)
      if (e.isDirectory()) copy(a, b)
      else { fs.copyFileSync(a, b); processingFiles++ }
    }
  }
  copy(PROCESSING_DIR, OUT_PROCESSING)
}

/* ---- the writing of record ----------------------------------------------
 * The markdown goes to the repository as well as the pages built from it, so
 * that what was written is there to read and to diff and not only what it was
 * turned into.
 *
 * Every .md in the repository is a page as far as Jekyll is concerned, and it
 * would render each one raw — ":::window" and heading markers and all — at a
 * URL nobody meant to publish. That is what happened the first time these
 * chapters were uploaded. "published: false" leaves the file where it is,
 * readable on GitHub, and stops Jekyll making a page of it. */
let written = 0
if (OUT_WRITING) {
  fs.mkdirSync(OUT_WRITING, { recursive: true })
  for (const entry of doc.chapters) {
    const from = path.join(CHAPTER_DIR, entry.file)
    if (!fs.existsSync(from)) continue
    const src = fs.readFileSync(from, 'utf8')
    const body = src.startsWith('---\n')
      ? src.replace(/^---\n/, '---\npublished: false      # the pages are built from this; Jekyll should not render it\n')
      : `---\npublished: false      # the pages are built from this; Jekyll should not render it\n---\n\n${src}`
    fs.writeFileSync(path.join(OUT_WRITING, entry.file), body, 'utf8')
    written++
  }
}

/* ---- the seed for the figures sheet --------------------------------------
 * Column A is the address and is the key: it is what a row is matched by, and
 * it is generated rather than typed. The rest is there to be read -- which
 * chapter, which section, what is in the slot now -- so that a row can be
 * found without holding the document in your head. */
if (SLOTS_OUT) {
  const cell = v => {
    const t = String(v ?? '')
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  const cols = ['address', 'chapter', 'section', 'slot', 'kind', 'id', 'shows', 'title', 'caption', 'width', 'height']
  const csv = [cols.join(','), ...SLOTS.map(r => cols.map(c => cell(r[c])).join(','))].join('\r\n') + '\r\n'
  fs.mkdirSync(path.dirname(path.resolve(SLOTS_OUT)), { recursive: true })
  fs.writeFileSync(SLOTS_OUT, csv, 'utf8')   // CRLF and no BOM: what Sheets imports cleanly
  console.log(`slots → ${SLOTS_OUT}  (${SLOTS.length} window(s) and figure(s))`)
}

console.log(`${SITE_MODE ? 'site' : 'dev'} build → ${OUT}`)
console.log(`  three ${THREE_V}, lil-gui ${GUI_V}  (${SITE_MODE ? 'jsdelivr' : 'node_modules'})`)
for (const c of chapters) {
  console.log(`  ${c.slug}.html  ${c.figures} figure(s), ${c.sections.length} section(s)`)
}
console.log(`  index.html, lib/ (${fs.readdirSync(OUT_LIB).length} files), posters/ (${posters.length})`
  + (processingFiles ? `, processing/ (${Object.keys(PROCESSING).length} sketches, ${processingFiles} files)` : '')
  + (written ? `, ${written} markdown file(s)` : ''))
// the variant stylesheets, all of them: a version is only as good as the
// sheet that makes it, and a missing one silently returns the page to book.css
// Dev needs them too: the preview links one, so it has to be there.
if (fs.existsSync(path.join(THESIS, 'variants'))) {
  const dir = SITE_MODE ? under(SITE.variants) : path.join(OUT, 'variants')
  fs.mkdirSync(dir, { recursive: true })
  for (const f of fs.readdirSync(path.join(THESIS, 'variants'))) {
    fs.copyFileSync(path.join(THESIS, 'variants', f), path.join(dir, f))
  }
}

/* ---- the chooser ---------------------------------------------------------
 * One page offering the versions, so they can be put beside each other rather
 * than described. It is written by every variant build and is the same each
 * time, which is what makes it safe to write twice. */
if (SITE_MODE && (doc.versions?.length ?? 0) > 1) {
  const dir = under(SITE.chooser)
  fs.mkdirSync(dir, { recursive: true })
  const rows = doc.versions.map(v => `
      <li>
        <a href="${SITE.chooser}${esc(v.id)}/">
          <span class="v-id">${esc(v.id)}</span>
          <span class="v-title">${esc(v.title)}</span>
        </a>
        ${v.note ? `<p class="v-note">${esc(v.note)}</p>` : ''}
      </li>`).join('')
  fs.writeFileSync(path.join(dir, 'index.html'), `${head(`${doc.title} — versions`, {
    description: `Versions of ${doc.title}, side by side.`,
    variant: '',                 // the chooser belongs to no version
    base: SITE.chooser,
    places: [],                  // and to no reading order: it is the way in
  })}
<body class="plain">
  <main class="page">
    <div class="chapter-head">
      <p class="kicker">${esc(doc.shortTitle || doc.title)}</p>
      <h1>${esc(doc.title)}</h1>
      <p class="abstract">${esc(doc.author)} · ${esc(doc.affiliation)}<br>${esc(PINNED)}</p>
    </div>
    <h2 id="versions">Versions</h2>
    <p>The same text, set two ways. Each opens at its own contents.</p>
    <ul class="versions">${rows}
    </ul>
  </main>
</body>
</html>
`)
}

/* ---- what this build published -----------------------------------------
 * The document no longer has a folder to itself: its pages sit beside drafts/
 * and notes/, its markdown beside hand-written files, its posters beside
 * hand-made figures. A publish therefore cannot empty a folder and refill it
 * — that would delete work this build did not make.
 *
 * So it writes down what it produced, and a publish deletes what the previous
 * one left and nothing else. A file this build has never written is a file it
 * will never remove. */
if (SITE_MODE) {
  const root = under('/MaximalistAssemblage/')
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const full = path.join(dir, e.name)
    return e.isDirectory() ? walk(full) : [full]
  })
  const files = walk(root)
    .map(f => path.relative(root, f).split(path.sep).join('/'))
    .filter(f => f !== MANIFEST_NAME)
    .sort()
  const manifestAt = path.join(root, ...MANIFEST_NAME.split('/'))
  fs.mkdirSync(path.dirname(manifestAt), { recursive: true })
  fs.writeFileSync(manifestAt,
    JSON.stringify({
      note: 'Written by thesis/build.mjs. The publish step deletes the files listed'
          + ' by the PREVIOUS build and nothing else, so that hand-made files in the'
          + ' same folders are never touched. Do not edit by hand.',
      // No timestamp. Git records when a file was written far better than the
      // file can, and a timestamp here would change on every build -- so the
      // manifest would differ every time even when the list did not, the
      // publish would never see "nothing to commit", and the daily run would
      // put a commit in the history every day saying nothing had changed.
      files,
    }, null, 2) + '\n', 'utf8')
  console.log(`  ${files.length} file(s), listed in MaximalistAssemblage/${MANIFEST_NAME}`)
}

if (SITE_MODE) {
  console.log('  into:')
  for (const [what, dir] of [['pages', OUT], ['engine', OUT_LIB], ['figures', OUT_FIGS], ['writing', OUT_WRITING]]) {
    if (dir) console.log(`    ${what.padEnd(8)} ${path.relative(ROOT, dir)}`)
  }
}
if (TUNE_MODE) {
  const why = TUNE_FLAG ? '--tune'
    : SHEET_SETTINGS.tune === true ? 'tune: on at the top of the sheet'
    : 'the default'
  console.log(`  the tuning panel is built in (${why}) — open a page with ?tune=on`)
} else {
  console.log(`  no tuning panel (${NO_TUNE ? '--no-tune' : 'tune: off at the top of the sheet'})`)
}
if (!SITE_MODE) console.log(`  read it at https://localhost:5173/thesis/preview/`)
else console.log('  copy site\\MaximalistAssemblage\\ into the Pages repo (it mirrors the repository, folder for folder)')
if (warnings.length) {
  console.log(`\n${warnings.length} thing(s) to look at:`)
  for (const w of warnings) console.log(`  ! ${w}`)
}
