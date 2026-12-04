// The figure, holding her asanas, in a window of her own.
//
// The same body module the room behind the pages runs — public/floating-skin/
// skin.js, the pregnant photogrammetry scan skinned to SMPL-X and drawn as a
// point cloud whose colour and displacement come from the embryo image. There
// she is behind the writing, at whatever window the page cuts, one of her at a
// time. Here she is the figure itself: a reader can turn her, come close, and
// watch one cycle of holds all the way round.
//
// Two pose sets ship beside the module and this runs either:
//
//     :::figure sketch=asanas
//     :::figure sketch=asanas params='{"standing":true}'
//
// seated is about a metre and as wide as it is tall; standing is a little over
// two, with an arm overhead. The module reports its own height from whichever
// payload it loaded, so the framing below is written against that number
// rather than against a guess at which set is running.
//
// The module is not imported by a bare path. It lives at /floating-skin/ with
// the dev server, which serves public/ at the root, and at /assets/floating-skin/
// on the site, where public/ is copied under assets/ — and a sketch is run both
// from its own page at the root and from inside a chapter three folders down,
// so nothing relative is right in both places. It is looked for at each in
// turn, and the one that answers with JavaScript is the one that is used.

const WHERE = ['/assets/floating-skin/', '/floating-skin/']

let body = null            // the module's handle, once it has loaded
let framed = false         // the camera has been set on her, once
let failed = ''
let turn = 0               // how far the reader has let her turn, in radians
const settings = { turning: 0.12, presence: 1 }

/** The first of WHERE that actually serves the module. */
async function findSkin() {
  for (const base of WHERE) {
    try {
      const res = await fetch(base + 'skin.js', { method: 'HEAD' })
      if (!res.ok) continue
      const type = res.headers.get('content-type') || ''
      if (!/javascript|ecmascript/i.test(type)) continue        // an SPA fallback page, not the module
      return new URL(base, location.origin).href
    } catch { /* try the next */ }
  }
  return null
}

export function setup(ctx) {
  const { THREE, scene, hint, gui, params = {} } = ctx
  scene.background = new THREE.Color(0x0e0e0c)

  // A point cloud carries its own colour; the lights are here for the sake of
  // anything the module may add that does not.
  scene.add(new THREE.HemisphereLight(0xffffff, 0x202028, 0.9))

  hint('loading her…')
  window.__asanasCtx = ctx          // a handle in DevTools, as the sketches have

  gui.add(settings, 'turning', 0, 0.5, 0.01).name('turning')
  gui.add(settings, 'presence', 0.2, 1, 0.02).name('presence')
  // Shut. Given a whole page of the book the panel is a box of sliders over
  // her shoulder; the reader who wants it opens it, and the reader who does
  // not gets the figure.
  gui.close?.()

  const standing = params.standing === true || params.standing === 'true'
    || params.pose === 'standing'

  findSkin().then(async base => {
    if (!base) {
      failed = 'the floating-skin module is not being served from either place this looked'
      hint(failed)
      return
    }
    const { createBody } = await import(/* @vite-ignore */ base + 'skin.js')
    body = await createBody({
      THREE,
      assets: base,
      quiet: true,
      payload: standing ? 'skin-data-standing.bin' : undefined,
    })
    scene.add(body.object)
    body.rest()
    window.__asanas = body                   // a handle in DevTools, as the sketches have
    hint(standing ? 'standing holds · drag to turn her' : 'seated holds · drag to turn her')
  }).catch(err => {
    failed = `she could not be loaded: ${err.message}`
    hint(failed)
    console.warn('[asanas]', err)
  })
}

/* Put the camera on her, from where she actually is.
 *
 * Not from body.height and an assumed pair of feet at y = 0: the module hands
 * back a figure placed as the room wants it, and the seated payload hangs from
 * about y = 0.3 down to y = -0.58, so a camera aimed at half her height looks
 * over her head. The bounding box is the only thing that knows, so the box is
 * what this reads.
 *
 * She turns, so the distance is fitted to the widest she will ever be from
 * here -- the larger of her two horizontal extents, taken as a radius -- and
 * to her height, whichever needs the room, and then backed off by that radius
 * again so a shoulder swinging towards the camera does not come through it. */
function frame(ctx) {
  const { THREE, camera, controls } = ctx
  const box = new THREE.Box3().setFromObject(body.object)
  if (box.isEmpty()) return
  const mid = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  const radius = Math.max(size.x, size.z) / 2
  const vfov = (camera.fov * Math.PI) / 180
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect)
  const dist = Math.max(size.y / 2 / Math.tan(vfov / 2), radius / Math.tan(hfov / 2)) * 1.25 + radius

  controls?.target.copy(mid)
  camera.position.set(mid.x, mid.y, mid.z + dist)
  camera.near = Math.max(0.01, dist / 100)
  camera.far = dist * 20
  camera.updateProjectionMatrix()
  controls?.update()
}

export function draw(ctx, dt) {
  if (!body) return

  // Framed on the first frame she exists, and not in setup: the orbit controls
  // are given their own target when the embed starts, and anything written
  // into the camera before that is simply overwritten. Framed from her own
  // measured height, not from which set this is, so the window fits the arm
  // overhead when there is one and is not mostly empty room when there is not.
  if (!framed) {
    framed = true
    frame(ctx)
  }
  // She turns slowly on her own so that a reader who never touches the figure
  // still sees her from more than one side; the slider takes it to nothing.
  turn += dt * settings.turning
  body.object.rotation.y = turn

  const r = ctx.renderer
  const size = r?.getSize?.(ctx._size ?? (ctx._size = new ctx.THREE.Vector2()))
  const pixels = size ? size.x * size.y : 0
  body.update(dt, {
    pixels,
    devicePixels: pixels * (r?.getPixelRatio?.() ?? 1) ** 2,
    state: 'watching',
    inWindow: true,
  })
  if (body.setPresence) body.setPresence(settings.presence)
}

export function dispose() {
  body?.dispose?.()
  body = null
  framed = false
  turn = 0
}
