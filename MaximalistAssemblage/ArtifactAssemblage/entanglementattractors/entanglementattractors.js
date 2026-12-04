/* =============================================================================
 *  EntanglementAttractors  —  Entanglement, with the points pulling on each
 *  other. p5.js (WEBGL), after the Processing (P3D) sketch by Amy Traylor.
 *
 *  Every pixel of a source image becomes a point in a 3D cube (its R,G,B mapped
 *  to x,y,z). grid.png is a normal map, so every pixel is a unit vector and the
 *  cloud is a hollow shell at radius SIZER, not a filled cube -- measured, all
 *  720,000 points sit between 497 and 503. The shell is not evenly covered:
 *  split into eight bands of equal solid angle, the two green poles hold 23%
 *  each where an even share would be 12.5%, and the equator holds 8%. That is
 *  the image, not the code.
 *
 *  A rotating, flickering subset of those points is drawn, and a set of movers
 *  travels between them. In Entanglement each mover only ever heads for its own
 *  target and they meet by coincidence. Here each one also feels the others:
 *  it is drawn toward the middle of whatever is within PULL and pushed back out
 *  of whatever is within KEEP, so the points gather, hold together a while and
 *  shed members, instead of passing. Its target is still what carries it across
 *  the shell -- the pull decides who it travels with.
 *  Any two that come within LINK start a link, which strengthens while they
 *  stay near and lets go once they drift past BREAK -- so a line is distance
 *  and time, not distance alone. Where three links hold at once, the triangle
 *  between them fills red at low opacity, and because nothing clears the frame
 *  those faces settle into the trails.
 *
 *  PeasyCam -> orbitControl() + a camera at distance 3200.
 *  p5 INSTANCE MODE.
 * ========================================================================== */

(function () {
  "use strict";

  const CONTAINER_ID = "entanglementattractors-sketch";
  const IMG_SRC = "assets/grid.png";
  const SIZER   = 500;      // cube half-extent, and so the shell's radius
  const STEP    = 2500;     // draw every Nth point (as in the original)

  const sketch = function (p) {
    let img, cam;
    let pts;                 // Float32Array, flat [x,y,z, x,y,z, ...]
    let numPts = 0;
    let rot = 0.1;
    const inc = 0.0001;
    let sky;
    let gl;

    // ---- Mover (Shiffman) ------------------------------------------------
    // The cloud is a shell: every pixel of grid.png is a unit vector, so all
    // 720,000 targets sit at radius 500. A target redrawn every frame averaged
    // to the middle of that shell, which is the origin, so the movers pooled
    // there -- measured, a median radius of 337. A target held until it is
    // reached makes the trip out the thing that happens instead.
    // A target drawn at random from anywhere on the shell is as likely to be
    // behind the mover as ahead, so every errand began with a hairpin and the
    // path read as a random walk. The next one is now chosen from a few
    // candidates by how nearly it lies ahead of where the mover is already
    // going, and EASE keeps the steering itself from snapping between the
    // three wants: what the mover acts on is a vector that follows the blend
    // rather than being it.
    const AIM_TRIES = 14;     // candidate targets looked at
    const MIN_TRIP = 300;     // and the shortest trip worth setting out on
    const EASE = 0.045;       // how fast an intention may change, per frame
    const ARRIVED = 60;       // near enough to call it reached
    const SLOWING = 120;      // start braking this far out; braking distance
                              // goes with speed, and these move slowly
    const GIVE_UP = 600;      // frames, so a slow mover is not stuck on one point

    // What the points do to each other. PULL is wider than the LINK below, so a
    // point feels a neighbour before it is joined to it and the gathering comes
    // first. KEEP is what keeps them off each other, and it is deliberately
    // close under LINK: a pair that joins is already inside it and being shoved
    // back out, so joining and parting are the same movement. Above LINK it
    // kills the sketch outright -- at KEEP 330 against LINK 280, nothing ever
    // held and there was not a line on the screen.
    const PULL = 420;
    const KEEP = 300;
    const W_TARGET = 1.4;     // its own errand
    const W_PULL   = 0.9;     // the company it keeps
    const W_KEEP   = 3.0;     // and the room it wants, which it wants badly
    const SHOVE = 3;          // how hard the push stiffens as they close

    class Mover {
      constructor(x, y, z) {
        this.location = p.createVector(x, y, z);
        this.velocity = p.createVector(0, 0, 0);
        this.topspeed = p.random(2, 3.6);   // slower than Entanglement's 5 to 9
        // The force cap is what sets how sharply a mover may turn: a steer of
        // 0.2 against a speed of 3 is about four degrees in a frame, and the
        // movers were saturating it every frame, which is the wander itself.
        this.mag = p.random(0.015, 0.08);  // steering force, capped per mover
        this.target = p.createVector(x, y, z);
        this.want = p.createVector(0, 0, 0);   // the intention it is acting on
        this.held = 0;
        this.retarget();
      }
      retarget() {
        const heading = this.velocity.copy();
        const moving = heading.magSq() > 1e-6;
        if (moving) heading.normalize();
        let best = null, bestAhead = -Infinity;
        for (let t = 0; t < AIM_TRIES; t++) {
          const q = randPt();
          const dx = q.x - this.location.x, dy = q.y - this.location.y, dz = q.z - this.location.z;
          const far = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (far < MIN_TRIP) continue;          // not worth setting out for
          // how nearly it lies ahead: 1 straight on, -1 straight back
          const ahead = moving ? (dx * heading.x + dy * heading.y + dz * heading.z) / far : 0;
          if (ahead > bestAhead) { bestAhead = ahead; best = q; }
        }
        if (!best) best = randPt();              // nothing far enough; take any
        this.target.set(best.x, best.y, best.z);
        this.held = 0;
      }
      // The velocity it would like to have, heading for one point. Braking
      // inside SLOWING is for its own target, so it lands instead of sailing
      // past; the pull toward neighbours does not brake, or a crowd would
      // stall the moment it formed.
      desiredToward(point, brake) {
        const d = p5.Vector.sub(point, this.location);
        const away = d.mag();
        if (away === 0) return p.createVector(0, 0, 0);
        d.setMag(brake && away < SLOWING ? this.topspeed * (away / SLOWING) : this.topspeed);
        return d;
      }
      update(others) {
        const away = p5.Vector.dist(this.location, this.target);

        const middle = p.createVector(0, 0, 0);
        const room = p.createVector(0, 0, 0);
        let near = 0, crowded = false;
        for (const o of others) {
          if (o === this) continue;
          const d = p5.Vector.dist(this.location, o.location);
          if (d < PULL) { middle.add(o.location); near++; }
          if (d > 0 && d < KEEP) {
            const back = p5.Vector.sub(this.location, o.location);
            // Stiffer than a straight ramp: at half of KEEP this is already
            // most of full, so a pair that gets close is thrown apart rather
            // than eased apart.
            back.setMag(Math.pow((KEEP - d) / KEEP, 1 / SHOVE));
            room.add(back);
            crowded = true;
          }
        }

        // three wants, blended, then one steering force out of the difference
        const desired = p5.Vector.mult(this.desiredToward(this.target, true), W_TARGET);
        if (near) {
          middle.div(near);
          desired.add(p5.Vector.mult(this.desiredToward(middle, false), W_PULL));
        }
        if (crowded) {
          room.setMag(this.topspeed);
          desired.add(p5.Vector.mult(room, W_KEEP));
        }
        if (desired.magSq() > 0) desired.limit(this.topspeed);
        // The intention follows the blend instead of being it, so a neighbour
        // coming into PULL or a push switching on bends the course rather than
        // breaking it.
        this.want.lerp(desired, EASE);
        if (this.want.magSq() > 0) {
          const steer = p5.Vector.sub(this.want, this.velocity);
          steer.limit(this.mag);
          this.velocity.add(steer);
        }

        this.velocity.limit(this.topspeed);
        this.location.add(this.velocity);
        this.held++;
        if (away < ARRIVED || this.held > GIVE_UP) this.retarget();
      }
    }

    // ---- the set ---------------------------------------------------------
    // Every pair carries a strength in 0..1. Distance says whether the pair is
    // holding this frame; time is the climb and the fall, so a pair that
    // brushes past draws almost nothing and a pair that travels together draws
    // a full line. LINK and BREAK are apart on purpose: a link that has formed
    // holds further out than it took to make, so a line does not stutter on and
    // off while a pair sits at the threshold.
    // Sixteen rather than Entanglement's twelve: 120 pairs instead of 66, so
    // there is more coming and going without touching how a single link
    // behaves. The triangle search is n^3 -- 560 triples a frame at sixteen,
    // 3,276 at the cap.
    const POINTS = 16;        // movers to begin with
    const MAX_POINTS = 28;    // clicks past this add nothing; the work is n^3
    // Entanglement's thresholds do not carry over: the pull moves every distance
    // in. These four and KEEP set the size of the thing. KEEP is a floor -- no
    // pair gets under it, measured -- so the spacing of a joined group is KEEP,
    // and LINK a little above it is what a group can reach across. Raising all
    // of them together is how the sketch was opened out: at KEEP 260 and LINK
    // 280 the points sat at a median radius of 340 inside a shell of 500, and
    // at KEEP 350 and LINK 380 that went to 442 with the widest span at 1172,
    // which is past the shell's own diameter. KEEP then came back to 300 to
    // leave a triangle room to close: with the floor at 92% of LINK, three
    // points could almost never be mutually in range.
    //
    // BREAK sits close over LINK so that letting go follows soon after the
    // push has done its work.
    const LINK  = 380;        // come within this and a pair starts to hold
    const BREAK = 395;        // drift past this and it lets go
    const GROW = 0.055;       // how fast a held pair climbs to full
    const FADE = 0.07;        // and how fast a loosed one falls away
    const LINE_ALPHA = 50;    // the line, at full strength
    // Pulling the points together put 34.5 triangles a frame on the screen
    // against Entanglement's 3.7, and at alpha 4 twenty seconds of that was
    // a solid red body. Here a face waits until all three of its sides are
    // strong, so the red means a triple that has held and not one passing.
    const FACE_AT = 0.75;     // all three sides at least this strong
    const FACE_ALPHA = 2;     // the red face, at full strength
    const MAX_JOINED = 3;     // points in one joined group; a triangle is the
                              // most that can happen, and nothing joins a
                              // group that already has three in it
    // The cap gives a joined group every reason to last: three points that hold
    // each other travel together and nothing else may join them, so the only
    // thing that would ever part them is drifting past BREAK, and their own
    // pull is what stops that. A link is therefore given a life. It lets go at
    // HOLD_FOR whatever the distance, and the pair sits out COOL_FOR before it
    // can take hold again, which is long enough for both to find other company.
    // In frames, like everything else here: the whole sketch is per-frame, so a
    // slow machine runs all of it slowly together rather than out of step.
    const HOLD_FOR = 240;     // frames a link may last
    const COOL_FOR = 150;     // and frames before that pair may join again
    const DOT = 9;            // a point, so an unjoined one is still there
    const DOT_ALPHA = 70;
    const TRIES = 40;         // attempts at a clear spot before taking the best

    class Constellation {
      constructor() {
        this.movers = [];
        this.strength = [];        // strength[i][j] for i < j
        this.age = [];             // frames held; negative while cooling off
      }
      // A point arrives where nothing can reach it, so the sketch opens with
      // twelve points and no lines at all, and a point added by a click comes
      // in unattached too. Best of TRIES, since on a shell of this size the
      // later points have less room to be clear in.
      freeSpot() {
        let best = null, bestGap = -1;
        for (let t = 0; t < TRIES; t++) {
          const q = randPt();
          let gap = Infinity;
          for (const m of this.movers) {
            const L = m.location;
            const d = p.dist(q.x, q.y, q.z, L.x, L.y, L.z);
            if (d < gap) gap = d;
          }
          if (gap > bestGap) { bestGap = gap; best = q; }
          if (gap > BREAK) break;        // clear of even a held link
        }
        return best;
      }
      add() {
        if (this.movers.length >= MAX_POINTS) return;
        const q = this.freeSpot();
        this.movers.push(new Mover(q.x, q.y, q.z));
        const n = this.movers.length;
        const next = [], nextAge = [];
        for (let i = 0; i < n; i++) {
          const row = new Float32Array(n);
          if (this.strength[i]) row.set(this.strength[i]);  // keep what held
          next.push(row);
          const old = new Float32Array(n);
          if (this.age[i]) old.set(this.age[i]);
          nextAge.push(old);
        }
        this.strength = next;
        this.age = nextAge;
      }
      draw() {
        const ms = this.movers, n = ms.length;
        for (const m of ms) m.update(ms);

        // A joined group is three points at most, so what the sketch draws is
        // loose points, single lines, paths of three and closed triangles --
        // and a triangle is as far as anything gets. The groups are found each
        // frame by union-find over the links that exist: a pair may start a new
        // link only if the two groups it would merge come to three or fewer, or
        // if both ends are already in the same group, which is the third side
        // of a triangle closing. A link that has formed is never cut by this
        // rule, only by distance.
        const root = new Int16Array(n), count = new Int16Array(n);
        for (let i = 0; i < n; i++) { root[i] = i; count[i] = 1; }
        const find = (x) => { while (root[x] !== x) { root[x] = root[root[x]]; x = root[x]; } return x; };
        const join = (x, y) => {
          const a = find(x), b = find(y);
          if (a === b) return;
          root[b] = a; count[a] += count[b];
        };
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) if (this.strength[i][j] > 0) join(i, j);
        }

        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const a = ms[i].location, b = ms[j].location;
            const d = p.dist(a.x, a.y, a.z, b.x, b.y, b.z);
            const was = this.strength[i][j];
            const age = this.age[i][j] + 1;
            this.age[i][j] = age;
            let holding;
            if (was > 0) {
              holding = d < BREAK && age < HOLD_FOR;
            } else {
              const ri = find(i), rj = find(j);
              const room = ri === rj || count[ri] + count[rj] <= MAX_JOINED;
              holding = age >= 0 && d < LINK && room;
              if (holding) join(i, j);   // so the next pair this frame sees it
            }
            let s = was + (holding ? GROW : -FADE);
            if (s < 0) s = 0; else if (s > 1) s = 1;
            this.strength[i][j] = s;
            if (s === 0 && was > 0) this.age[i][j] = -COOL_FOR;   // sit this one out
            else if (s > 0 && was === 0) this.age[i][j] = 0;      // a life begins
          }
        }

        // The faces go down first, so the lines read over them. A triangle is
        // only as strong as its weakest side, which is what keeps the red from
        // arriving before all three links are there.
        p.push();
        p.noStroke();
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            if (this.strength[i][j] <= 0) continue;
            for (let k = j + 1; k < n; k++) {
              const t = Math.min(this.strength[i][j], this.strength[i][k], this.strength[j][k]);
              if (t < FACE_AT) continue;
              const a = ms[i].location, b = ms[j].location, c = ms[k].location;
              p.fill(255, 0, 0, FACE_ALPHA * t);
              p.beginShape(p.TRIANGLES);
              p.vertex(a.x, a.y, a.z);
              p.vertex(b.x, b.y, b.z);
              p.vertex(c.x, c.y, c.z);
              p.endShape();
            }
          }
        }
        p.pop();

        p.push();
        p.noFill();
        p.strokeWeight(2);
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const s = this.strength[i][j];
            if (s <= 0) continue;
            const a = ms[i].location, b = ms[j].location;
            p.stroke(255, LINE_ALPHA * s);
            p.line(a.x, a.y, a.z, b.x, b.y, b.z);
          }
        }
        p.pop();

        // The points last, over everything. Without these a point that is
        // joined to nothing is not on the screen at all, and the sketch would
        // open on an empty cloud rather than on twelve separate points.
        p.push();
        p.noStroke();
        p.fill(255, DOT_ALPHA);
        for (const m of ms) {
          p.push();
          p.translate(m.location.x, m.location.y, m.location.z);
          p.ellipse(0, 0, DOT, DOT);
          p.pop();
        }
        p.pop();
      }
    }

    function randPt() {
      const i = Math.floor(p.random(numPts));
      return { x: pts[i * 3], y: pts[i * 3 + 1], z: pts[i * 3 + 2] };
    }

    // ---- point cloud -----------------------------------------------------
    function buildPoints() {
      img.loadPixels();
      const px = img.pixels;              // RGBA per pixel
      numPts = px.length / 4;
      pts = new Float32Array(numPts * 3);
      for (let i = 0; i < numPts; i++) {
        const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
        pts[i * 3]     = (r / 255 * 2 - 1) * SIZER;  // map 0..255 -> -1..1 * sizer
        pts[i * 3 + 1] = (g / 255 * 2 - 1) * SIZER;
        pts[i * 3 + 2] = (b / 255 * 2 - 1) * SIZER;
      }
    }

    function drawSphere() {
      p.push();
      p.rotateY(rot / p.random(9.5, 10));
      p.rotateX(p.PI / p.random(15.5, 16));
      p.rotateY(p.PI / 12);
      p.rotateZ(p.PI);
      for (let i = 0; i < numPts; i += STEP) {
        p.push();
        p.translate(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]);
        p.rotateY(rot);
        p.rotateX(rot / 2);
        p.rotateZ(-rot / 3);
        rot += inc;
        p.stroke(50, 25);
        p.strokeWeight(2);
        p.fill(200 * Math.abs(Math.sin(p.frameCount / p.random(95, 100))), 25);
        p.ellipse(0, 0, 15, 15);
        p.pop();
      }
      p.pop();
    }

    function containerSize() {
      const el = document.getElementById(CONTAINER_ID);
      const w = (el && el.clientWidth)  || window.innerWidth;
      const h = (el && el.clientHeight) || window.innerHeight;
      return { w: Math.max(1, w), h: Math.max(1, h) };
    }

    p.preload = function () { img = p.loadImage(IMG_SRC); };

    p.setup = function () {
      const sz = containerSize();
      const c = p.createCanvas(sz.w, sz.h, p.WEBGL);
      c.parent(CONTAINER_ID);
      // keep the drawing buffer so frames accumulate into trails (no clear)
      p.setAttributes("preserveDrawingBuffer", true);
      gl = p.drawingContext;

      buildPoints();

      cam = p.createCamera();
      cam.setPosition(0, 0, 3200);
      cam.lookAt(0, 0, 0);

      sky = new Constellation();
      for (let i = 0; i < POINTS; i++) sky.add();

      p.background(0);
    };

    p.draw = function () {
      // flat, additive-style accumulation: no depth test, no per-frame clear
      gl.disable(gl.DEPTH_TEST);
      p.orbitControl();

      drawSphere();
      sky.draw();
    };

    p.mousePressed = function () {
      // only add a point on a plain click inside the canvas (ignore orbit drags elsewhere)
      if (p.mouseX >= 0 && p.mouseX <= p.width && p.mouseY >= 0 && p.mouseY <= p.height) {
        sky.add();
      }
    };

    p.windowResized = function () {
      const sz = containerSize();
      p.resizeCanvas(sz.w, sz.h);
      p.background(0);
    };

    p.keyPressed = function () {
      if (p.key === "b" || p.key === "B") p.background(0); // clear the trails
    };
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { new p5(sketch); });
  } else {
    new p5(sketch);
  }
})();
