/* =============================================================================
 *  Entanglement3  —  p5.js (WEBGL) port of the Processing (P3D) sketch
 *  by Amy Traylor.
 *
 *  Every pixel of a source image becomes a point in a 3D cube (its R,G,B mapped
 *  to x,y,z). grid.png is a normal map, so every pixel is a unit vector and the
 *  cloud is a hollow shell at radius SIZER, not a filled cube -- measured, all
 *  720,000 points sit between 497 and 503. The shell is not evenly covered:
 *  split into eight bands of equal solid angle, the two green poles hold 23%
 *  each where an even share would be 12.5%, and the equator holds 8%. That is
 *  the image, not the code.
 *
 *  A rotating, flickering subset of those points is drawn, and a set
 *  of movers travels between them, each holding its target until it arrives.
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

  const CONTAINER_ID = "entanglement-sketch";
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
    const ARRIVED = 60;       // near enough to call it reached
    const SLOWING = 200;      // start braking this far out, so it lands
    const GIVE_UP = 600;      // frames, so a slow mover is not stuck on one point

    class Mover {
      constructor(x, y, z) {
        this.location = p.createVector(x, y, z);
        this.velocity = p.createVector(0, 0, 0);
        this.topspeed = p.random(5, 9);
        this.mag = p.random(0.03, 0.2);   // steering force, capped per mover
        this.target = p.createVector(x, y, z);
        this.held = 0;
        this.retarget();
      }
      retarget() {
        const q = randPt();
        this.target.set(q.x, q.y, q.z);
        this.held = 0;
      }
      update() {
        const desired = p5.Vector.sub(this.target, this.location);
        const away = desired.mag();
        // Brake inside SLOWING, so the mover lands on the point instead of
        // sailing past it and orbiting. Steering toward a target at full tilt
        // and never braking put the median radius at 626 against a shell of
        // 500, with excursions past 1600.
        const speed = away < SLOWING ? this.topspeed * (away / SLOWING) : this.topspeed;
        desired.setMag(speed);
        const steer = p5.Vector.sub(desired, this.velocity);
        steer.limit(this.mag);
        this.velocity.add(steer);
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
    const POINTS = 12;        // movers to begin with
    const MAX_POINTS = 24;    // clicks past this add nothing; the work is n^3
    // Measured over fifteen seconds of twelve movers, the pairwise distances
    // ran 319 at the tenth percentile, 514 at the thirty-third, 616 at the
    // median. LINK sits near the tenth, so at any moment about one pair in ten
    // holds and the web stays a web instead of a filled sheet. (Before the
    // movers held their targets they pooled near the origin and the same
    // percentiles were 226, 361 and 451 -- the thresholds move with the
    // movers, so re-measure before changing them.)
    const LINK  = 320;        // come within this and a pair starts to hold
    const BREAK = 400;        // drift past this and it lets go
    const GROW = 0.055;       // how fast a held pair climbs to full
    const FADE = 0.028;       // and how slowly a loosed one falls away
    const LINE_ALPHA = 50;    // the line, at full strength
    const FACE_ALPHA = 4;     // the red face, at full strength
    const DOT = 9;            // a point, so an unjoined one is still there
    const DOT_ALPHA = 70;
    const TRIES = 40;         // attempts at a clear spot before taking the best

    class Constellation {
      constructor() {
        this.movers = [];
        this.strength = [];        // strength[i][j] for i < j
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
        const next = [];
        for (let i = 0; i < n; i++) {
          const row = new Float32Array(n);
          if (this.strength[i]) row.set(this.strength[i]);  // keep what held
          next.push(row);
        }
        this.strength = next;
      }
      draw() {
        const ms = this.movers, n = ms.length;
        for (const m of ms) m.update();

        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const a = ms[i].location, b = ms[j].location;
            const d = p.dist(a.x, a.y, a.z, b.x, b.y, b.z);
            const holding = this.strength[i][j] > 0 ? d < BREAK : d < LINK;
            let s = this.strength[i][j] + (holding ? GROW : -FADE);
            if (s < 0) s = 0; else if (s > 1) s = 1;
            this.strength[i][j] = s;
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
              if (t <= 0) continue;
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
