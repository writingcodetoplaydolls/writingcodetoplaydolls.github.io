// Loops: Merce Cunningham's hands, four times over.
//
// In 2000 the OpenEnded Group captured Cunningham performing *Loops*, the solo
// he had by then drawn in towards his hands, and in 2008 the Cunningham
// Foundation released the capture as open data under a Creative Commons licence
// so the dance could be remade by people it would never meet. The release is
// four takes. This sketch draws them in the same space, so what the archive
// actually holds can be looked at: not the dance, but four attempts at it,
// agreeing for a moment and then going their own ways.
//
// The data is the hands only -- 21 segments each, wrist to fingertip, plus a
// stub of forearm reaching back to the elbow. There is no body. The figure
// stands at the height a body would put the hands, and the rest is missing in
// the way the archive leaves it missing.
//
// Built by tools/htr_to_joints.mjs out of the .htr files in the open-access
// release, which are hierarchical: a rest pose per hand, and per frame a set of
// Euler rotations relative to it. That script runs the forward kinematics and
// writes joint positions, so this file only has to read numbers:
//
//   public/data/loops-takes.json   joint names, the bones between them, and
//                                  what each take's two files say about
//                                  themselves -- including where they disagree
//   public/data/loops-take-N.bin   int16, quarter-millimetre steps,
//                                  frame -> joint -> x, y, z
//
// Ninety seconds of each take at 30 fps, which is 854 KB a take. The takes run
// 2.8, 5.0, 11.7 and 5.3 minutes, so this is their opening and not the whole of
// any of them.

const META = '/assets/data/loops-takes.json'

// int16 quarter-millimetres to metres
const TO_METRES = 1 / 4000

// Where the hands hang. The capture has no body and no floor, so the height is
// chosen rather than measured: roughly where a standing person's hands are when
// held in front of them, which is also where they meet a viewer in a headset.
const HEIGHT = 1.25

// One colour a take, picked to stay apart from each other for a reader who does
// not see red and green as different: orange, blue, bone, violet.
const COLOURS = { 1: 0xff8a3d, 2: 0x4ec9ff, 3: 0xf2efe6, 4: 0xc58cff }

const FPS = 30

const params = {
  showing: 'all',        // 'all' or '1' | '2' | '3' | '4'
  playing: true,
  speed: 1,
  trailSeconds: 2.5,
  bones: true,
  forearms: true,
  joints: true,
  trails: true,
}

let meta = null
const takes = new Map()        // take number -> { data, frames, bones, points, trail, group }
let root = null, grid = null, tipIndices = [], handBones = [], armBones = []
let ready = false, time = 0, say = () => {}
let showingControl = null

// ---- loading ---------------------------------------------------------------

async function loadMeta() {
  const res = await fetch(META)
  if (!res.ok) throw new Error(`${META} came back ${res.status}`)
  return res.json()
}

async function loadTake(spec) {
  const res = await fetch(spec.file)
  if (!res.ok) throw new Error(`${spec.file} came back ${res.status}`)
  const buf = await res.arrayBuffer()
  const data = new Int16Array(buf)
  const expected = spec.frames * meta.joints.length * 3
  if (data.length !== expected) {
    throw new Error(`${spec.file} holds ${data.length} values, not the ${expected} its metadata claims`)
  }
  return data
}

// ---- reading a pose out of the buffer --------------------------------------
// Frames are whole, time is not, so a pose is read twice and mixed. Hands move
// fast enough that stepping to the nearest frame shows as a stutter at the
// fingertips, which is exactly where the dance is.

function jointAt(data, frame, joint, out) {
  const stride = meta.joints.length * 3
  const a = Math.min(frame | 0, 0 | (data.length / stride - 1))
  const b = Math.min(a + 1, 0 | (data.length / stride - 1))
  const f = frame - (frame | 0)
  const ia = a * stride + joint * 3, ib = b * stride + joint * 3
  out[0] = (data[ia] + (data[ib] - data[ia]) * f) * TO_METRES
  out[1] = (data[ia + 1] + (data[ib + 1] - data[ia + 1]) * f) * TO_METRES
  out[2] = (data[ia + 2] + (data[ib + 2] - data[ia + 2]) * f) * TO_METRES
  return out
}

// ---- the three things drawn per take ---------------------------------------

function lineSet(THREE, colour, segments, opacity) {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segments * 2 * 3), 3))
  const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
    color: colour, transparent: true, opacity, depthWrite: false,
  }))
  line.frustumCulled = false
  return line
}

function buildTake(THREE, n, spec, data) {
  const group = new THREE.Group()
  const colour = new THREE.Color(COLOURS[n])

  // The hand, and the forearm, drawn apart. The forearm is one rigid 24 cm
  // segment carrying no data of its own -- it only says which way the arm went
  // -- and at that length it reads louder than the twenty bones that are the
  // dance, so it is given its own dimmer line.
  const bones = lineSet(THREE, colour, handBones.length, 0.95)
  const arms = lineSet(THREE, colour, armBones.length, 0.3)
  group.add(bones, arms)

  const jointPositions = new Float32Array(meta.joints.length * 3)
  const jointGeo = new THREE.BufferGeometry()
  jointGeo.setAttribute('position', new THREE.BufferAttribute(jointPositions, 3))
  const points = new THREE.Points(jointGeo, new THREE.PointsMaterial({
    color: colour, size: 0.009, sizeAttenuation: true, transparent: true, opacity: 0.9, depthWrite: false,
  }))
  points.frustumCulled = false
  group.add(points)

  // A trail is one polyline a fingertip, drawn as segments so all ten sit in
  // one buffer. It is cut to length every frame rather than rebuilt, because
  // the whole take is already in memory -- the trail is a window on it, not a
  // record of what has been shown.
  const maxSamples = Math.ceil(4.0 * FPS) + 1
  const trailPositions = new Float32Array(tipIndices.length * (maxSamples - 1) * 2 * 3)
  const trailGeo = new THREE.BufferGeometry()
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3))
  const trail = new THREE.LineSegments(trailGeo, new THREE.LineBasicMaterial({
    color: colour, transparent: true, opacity: 0.4, depthWrite: false,
  }))
  trail.frustumCulled = false
  group.add(trail)

  return { n, spec, data, frames: spec.frames, group, bones, arms, points, trail, maxSamples }
}

const scratch = [0, 0, 0]

function writeBones(data, frame, list, line) {
  const pos = line.geometry.attributes.position
  for (let i = 0; i < list.length; i++) {
    const [a, b] = list[i]
    jointAt(data, frame, a, scratch)
    pos.array[i * 6] = scratch[0]; pos.array[i * 6 + 1] = scratch[1]; pos.array[i * 6 + 2] = scratch[2]
    jointAt(data, frame, b, scratch)
    pos.array[i * 6 + 3] = scratch[0]; pos.array[i * 6 + 4] = scratch[1]; pos.array[i * 6 + 5] = scratch[2]
  }
  pos.needsUpdate = true
}

function updateTake(take, frame, trailSamples) {
  const { data } = take

  writeBones(data, frame, handBones, take.bones)
  writeBones(data, frame, armBones, take.arms)

  const jointPos = take.points.geometry.attributes.position
  for (let j = 0; j < meta.joints.length; j++) {
    jointAt(data, frame, j, scratch)
    jointPos.array[j * 3] = scratch[0]; jointPos.array[j * 3 + 1] = scratch[1]; jointPos.array[j * 3 + 2] = scratch[2]
  }
  jointPos.needsUpdate = true

  // Trails run backwards from now, and stop at the start of the take rather
  // than wrapping into the end of it: the first seconds should not be trailing
  // the last ones, which never happened in the same breath.
  const trailPos = take.trail.geometry.attributes.position
  const samples = Math.min(trailSamples, take.maxSamples)
  let v = 0
  for (const tip of tipIndices) {
    for (let s = 0; s < samples - 1; s++) {
      const f0 = frame - s, f1 = frame - s - 1
      if (f1 < 0) break
      jointAt(data, f0, tip, scratch)
      trailPos.array[v++] = scratch[0]; trailPos.array[v++] = scratch[1]; trailPos.array[v++] = scratch[2]
      jointAt(data, f1, tip, scratch)
      trailPos.array[v++] = scratch[0]; trailPos.array[v++] = scratch[1]; trailPos.array[v++] = scratch[2]
    }
  }
  take.trail.geometry.setDrawRange(0, v / 3)
  trailPos.needsUpdate = true
}

// ---- what the reader is told ----------------------------------------------

function describe() {
  if (params.showing === 'all') {
    return 'four takes of the same solo, together · click for one at a time'
  }
  const take = takes.get(Number(params.showing))
  if (!take) return ''
  const s = take.spec
  const rates = s.sourceFps.left === s.sourceFps.right
    ? `${s.sourceFps.left} fps`
    : `${s.sourceFps.left} fps left, ${s.sourceFps.right} fps right`
  const quirk = s.editGraph.length ? ' · blended from two parts'
    : s.disagrees.length ? ' · its two hands disagree' : ''
  return `take ${s.take} · ${s.fullSeconds}s captured at ${rates}${quirk} · click for the next`
}

function applyVisibility() {
  for (const take of takes.values()) {
    const on = params.showing === 'all' || Number(params.showing) === take.n
    take.group.visible = on
    take.bones.visible = params.bones
    take.arms.visible = params.bones && params.forearms
    take.points.visible = params.joints
    take.trail.visible = params.trails
    // Together, each take has to be read through the other three, so the four
    // are drawn back a little -- but only a little. Measured against the
    // background (#0b0c10), these four colours drop under the 3:1 that WCAG
    // 1.4.11 asks of a graphic below 0.535 opacity, whichever of them it is:
    // on a near-black ground, fading a line is the same as removing contrast
    // from it. So nothing goes below 0.6, where the worst of the four (the
    // violet) still measures 3.50:1, and the crowding is handled by the
    // click-through to one take and by the four toggles instead.
    //
    //   bones  0.95 alone / 0.70 together   7.27:1 / 4.38:1 worst case
    //   arms   0.65 / 0.60                  3.92:1 / 3.50:1
    //   joints 0.90 / 0.65                  6.61:1 / 3.92:1
    //   trails 0.80 / 0.60                  5.42:1 / 3.50:1
    const many = params.showing === 'all'
    take.bones.material.opacity = many ? 0.7 : 0.95
    take.arms.material.opacity = many ? 0.6 : 0.65
    take.points.material.opacity = many ? 0.65 : 0.9
    take.trail.material.opacity = many ? 0.6 : 0.8
  }
  say(describe())
}

// ---- setup -----------------------------------------------------------------

// A figure gives its WebGL context back when the reader scrolls past it and is
// built again on the way back, so setup can run more than once in a page. Every
// piece of module state belongs to one context and has to go with it.
export function dispose() {
  for (const take of takes.values()) {
    take.group.traverse(obj => { obj.geometry?.dispose(); obj.material?.dispose() })
  }
  // Taken out of the scene as well as freed. A disposed geometry still hanging
  // in the scene graph is uploaded to the card again by the next render, which
  // is how a figure that scrolls past twice ends up costing twice.
  root?.removeFromParent()
  grid?.removeFromParent()
  grid?.geometry?.dispose()
  grid?.material?.dispose()
  takes.clear()
  root = null; grid = null; ready = false; time = 0; showingControl = null
  tipIndices = []; handBones = []; armBones = []
}

export async function setup(ctx) {
  // Not dispose(): the old context is already gone and its geometries with it.
  takes.clear(); root = null; grid = null; ready = false; showingControl = null
  try { await build(ctx) } catch (err) {
    // A figure that cannot load says so where it stands, rather than leaving an
    // empty frame and the reason in a console nobody has open.
    ctx.hint(`Loops did not load: ${err.message}`)
    throw err
  }
}

async function build(ctx) {
  const { THREE, scene, camera, controls, hint, gui } = ctx
  say = hint
  scene.background = new THREE.Color(0x0b0c10)
  hint('reading the capture…')

  // Close enough that the hands are the subject: they are 20 cm across, and
  // the whole of both takes up less than a metre.
  camera.position.set(0.18, HEIGHT + 0.12, 0.62)
  controls.target.set(0, HEIGHT, 0)
  controls.update()

  // A floor to stand the scale up against: the hands are 20 cm across and mean
  // nothing floating in the dark.
  grid = new THREE.GridHelper(4, 16, 0x2b2f3a, 0x1b1e26)
  grid.material.transparent = true
  grid.material.opacity = 0.6
  scene.add(grid)

  try {
    meta = await loadMeta()
  } catch (err) {
    hint(`could not read ${META}: ${err.message}`)
    return
  }

  const isArm = i => /Arm(\.tip)?$/.test(meta.joints[i])
  handBones = meta.bones.filter(([a, b]) => !isArm(a) && !isArm(b))
  armBones = meta.bones.filter(([a, b]) => isArm(a) || isArm(b))

  tipIndices = meta.joints
    .map((name, i) => [name, i])
    .filter(([name]) => /(Thumb|Index|Middle|Ring|Pinky)Phalange\d\.tip$/.test(name))
    .map(([, i]) => i)

  root = new THREE.Group()
  root.position.y = HEIGHT
  scene.add(root)

  const loaded = await Promise.allSettled(meta.takes.map(async spec => {
    const data = await loadTake(spec)
    return buildTake(THREE, spec.take, spec, data)
  }))

  const failed = []
  for (let i = 0; i < loaded.length; i++) {
    if (loaded[i].status === 'fulfilled') {
      const take = loaded[i].value
      takes.set(take.n, take)
      root.add(take.group)
    } else {
      failed.push(`take ${meta.takes[i].take}: ${loaded[i].reason.message}`)
    }
  }
  if (!takes.size) {
    hint(`no takes loaded — ${failed.join('; ')}`)
    return
  }

  // Clicking is the gesture, so the hands themselves are what answers to it.
  for (const take of takes.values()) ctx.selectable(take.bones)

  const order = ['all', ...[...takes.keys()].map(String)]
  showingControl = gui.add(params, 'showing', order).name('showing').onChange(applyVisibility)
  gui.add(params, 'playing').name('playing')
  gui.add(params, 'speed', 0.1, 2, 0.05).name('speed')
  gui.add(params, 'trailSeconds', 0, 4, 0.1).name('trail (s)')
  gui.add(params, 'bones').name('bones').onChange(applyVisibility)
  gui.add(params, 'forearms').name('forearms').onChange(applyVisibility)
  gui.add(params, 'joints').name('joints').onChange(applyVisibility)
  gui.add(params, 'trails').name('trails').onChange(applyVisibility)

  ready = true
  applyVisibility()
  if (failed.length) say(`${describe()} — ${failed.join('; ')}`)

  if (import.meta.env?.DEV) {
    window.__loops = {
      params, meta, takes, tipIndices, handBones, armBones,
      get time() { return time }, get ready() { return ready },
      // the live module's own functions, so a check in the console is a check
      // on what is actually running and not on a second copy of the file
      setup, draw, dispose, applyVisibility,
    }
  }
}

// ---- the frame -------------------------------------------------------------

export function draw(ctx, dt) {
  if (!ready) return
  if (params.playing) time += dt * params.speed

  const samples = Math.max(2, Math.round(params.trailSeconds * FPS))
  for (const take of takes.values()) {
    if (!take.group.visible) continue
    // Each take loops in its own length, so they fall out of step and come
    // back again rather than being stretched onto one clock.
    const span = take.frames - 1
    const frame = ((time * FPS) % span + span) % span
    updateTake(take, frame, samples)
  }
}

// A click moves to the next take, and round again to all four.
export function onSelect() {
  if (!ready) return
  const order = ['all', ...[...takes.keys()].map(String)]
  params.showing = order[(order.indexOf(params.showing) + 1) % order.length]
  applyVisibility()
  // lil-gui does not watch the object, so the dropdown is told that a click
  // moved it; without this the panel and the scene drift apart.
  showingControl?.updateDisplay()
}

export function onEnterXR() {
  // In a headset the hands are life size and at the height of the viewer's own.
  if (root) root.position.y = HEIGHT
}

export function onExitXR() {}
