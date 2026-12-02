/* =============================================================================
 *  The controls for the sketch in this window: pause, and save a frame.
 *
 *  WCAG 2.2.2 (Pause, Stop, Hide, level A) applies to anything that moves by
 *  itself for more than five seconds beside other content. Each of these
 *  sketches is a window in a page of prose, so each one needs a way to stop it.
 *
 *  This file touches no sketch. It wraps the p5 constructor to get hold of the
 *  instance, then calls the instance's own noLoop() / loop(). It also pauses
 *  any video the sketch is using as a texture, and suspends the audio context
 *  if p5.sound is loaded -- stopping the drawing alone would leave those
 *  running unseen.
 *
 *  The buttons are icons. They sit on top of the drawing, where a word is a
 *  word printed over the work, and they are repeated in every one of these
 *  windows -- so the label is there but held back, and comes out on hover and
 *  on focus. It is a real <span>, not a tooltip and not an aria-label, so it
 *  is in the accessibility tree at all times and a screen reader names the
 *  button whether or not anything is hovering.
 *
 *  If the sketch turns out not to animate (the L-systems draw once and stop),
 *  there is no pause -- but there is still a frame worth saving.
 *
 *  Honours prefers-reduced-motion: the sketch is held still until asked for.
 *
 *  Load it BEFORE the sketch's own script.
 * ========================================================================== */

(function () {
  "use strict";

  var P5 = window.p5;
  if (!P5 || window.__sketchMotion) return;
  window.__sketchMotion = true;

  var instances = [];

  function Wrapped() {
    var made = Reflect.construct(P5, arguments);
    instances.push(made);
    return made;
  }
  Wrapped.prototype = P5.prototype;      // p5.prototype.registerMethod, addons
  Object.setPrototypeOf(Wrapped, P5);    // p5.Vector, p5.Geometry, p5.SoundFile
  window.p5 = Wrapped;

  var running = true;
  var resumeVideos = [];
  var holdBtn = null;
  var holdLabel = null;

  /* ---- icons -------------------------------------------------------------
   * One box, one weight, one colour: currentColor, so the button's own state
   * carries them. 24 units square to match the 24px target they sit in. */
  var MOUSE = '<g fill="none" stroke="currentColor" stroke-width="1.9" ' +
    'stroke-linejoin="round"><rect x="7.4" y="3.4" width="9.2" height="17.2" ' +
    'rx="4.6"/><path d="M7.4 9.4h9.2"/></g>';
  var BUTTON = '<path d="M12 3.4A4.6 4.6 0 007.4 8v1.4H12z" fill="currentColor"/>';
  var WHEEL = '<rect x="11" y="4.9" width="2" height="3.6" rx="1" fill="currentColor"/>';

  var ICON = {
    pause: '<rect x="7" y="5" width="3.6" height="14" rx="1"/>' +
           '<rect x="13.4" y="5" width="3.6" height="14" rx="1"/>',
    play:  '<path d="M8.5 5.3v13.4L19 12z"/>',
    save:  '<g fill="none" stroke="currentColor" stroke-width="2" ' +
           'stroke-linecap="round" stroke-linejoin="round">' +
           '<path d="M12 3.5v10.5"/><path d="M7.5 9.5L12 14l4.5-4.5"/>' +
           '<path d="M4.5 16.5v2.2a1.3 1.3 0 001.3 1.3h12.4a1.3 1.3 0 001.3-1.3v-2.2"/>' +
           '</g>',

    /* The four mouse gestures: one mouse, drawn the same way every time, and
       only the mark on it changes. A filled left button is the whole of the
       click icon -- it is the mark everyone knows, and anything added to it
       is noise. */
    click: MOUSE + BUTTON,
    drag:  MOUSE + BUTTON +
           '<g fill="none" stroke="currentColor" stroke-width="1.9" ' +
           'stroke-linecap="round" stroke-linejoin="round">' +
           '<path d="M5.8 12H1.8"/><path d="M3.5 10.2 1.7 12l1.8 1.8"/>' +
           '<path d="M18.2 12h4"/><path d="M20.5 10.2 22.3 12l-1.8 1.8"/></g>',
    zoom:  MOUSE + WHEEL +
           '<g fill="none" stroke="currentColor" stroke-width="1.9" ' +
           'stroke-linecap="round" stroke-linejoin="round">' +
           '<path d="M20.8 7.4v9.2"/><path d="M19.2 9 20.8 7.4 22.4 9"/>' +
           '<path d="M19.2 15 20.8 16.6 22.4 15"/></g>',
    move:  MOUSE +
           '<g fill="none" stroke="currentColor" stroke-width="1.9" ' +
           'stroke-linecap="round"><path d="M2.6 8.2h3"/>' +
           '<path d="M1.2 12.4h4.4"/><path d="M2.6 16.6h3"/></g>',
    keys:  '<g fill="none" stroke="currentColor" stroke-width="1.9" ' +
           'stroke-linejoin="round">' +
           '<rect x="3.2" y="5.6" width="17.6" height="12.8" rx="3"/>' +
           '<path d="M7.4 14.6h9.2" stroke-linecap="round"/></g>'
  };

  var ARROWS = ["↑", "↓", "←", "→"];

  function icon(name) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      ICON[name] + '</svg>';
  }

  function videos() {
    return Array.prototype.slice.call(document.querySelectorAll("video, audio"));
  }

  function hold() {
    running = false;
    instances.forEach(function (i) { try { i.noLoop(); } catch (e) {} });
    resumeVideos = videos().filter(function (v) { return !v.paused; });
    resumeVideos.forEach(function (v) { try { v.pause(); } catch (e) {} });
    try {
      var ctx = window.getAudioContext && window.getAudioContext();
      if (ctx && ctx.state === "running") ctx.suspend();
    } catch (e) {}
    label();
  }

  function release() {
    running = true;
    instances.forEach(function (i) { try { i.loop(); } catch (e) {} });
    resumeVideos.forEach(function (v) { v.play().catch(function () {}); });
    resumeVideos = [];
    try {
      var ctx = window.getAudioContext && window.getAudioContext();
      if (ctx && ctx.state === "suspended") ctx.resume();
    } catch (e) {}
    label();
  }

  function label() {
    if (!holdBtn) return;
    holdBtn.innerHTML = icon(running ? "pause" : "play");
    holdBtn.appendChild(holdLabel);
    holdLabel.textContent = running ? "Pause" : "Play";
  }

  /* ---- saving a frame ----------------------------------------------------
   * The largest canvas on the page is the sketch. p5 keeps the WebGL drawing
   * buffer, so a read usually returns the frame that is on the screen; where
   * it does not, drawing again in the same task as the read is what makes the
   * difference between an image and a blank one.
   *
   * That redraw is skipped while the sketch is paused. Someone who has
   * stopped it has chosen the frame they are looking at, and drawing one more
   * would save them a frame they never saw. */
  function biggestCanvas() {
    var all = Array.prototype.slice.call(document.querySelectorAll("canvas"));
    all.sort(function (a, b) { return b.width * b.height - a.width * a.height; });
    return all[0] || null;
  }

  function stamp() {
    var d = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
      "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "").slice(0, 48) || "sketch";
  }

  function saveFrame(btn) {
    var c = biggestCanvas();
    if (!c) return say(btn, "Nothing to save");
    if (running) instances.forEach(function (i) { try { i.redraw(); } catch (e) {} });
    var url;
    try {
      url = c.toDataURL("image/png");
    } catch (e) {
      return say(btn, "Cannot save");        // a canvas tainted by a cross-origin image
    }
    var a = document.createElement("a");
    a.href = url;
    a.download = slug(document.title) + "-" + stamp() + ".png";
    document.body.appendChild(a);
    a.click();
    a.remove();
    say(btn, "Saved");
  }

  /** Show a word on a button for a moment, then put its own name back. */
  function say(btn, text) {
    var lbl = btn.querySelector(".sketch-ctl-label");
    if (!lbl) return;
    var was = lbl.textContent;
    lbl.textContent = text;
    btn.classList.add("is-saying");
    setTimeout(function () {
      lbl.textContent = was;
      btn.classList.remove("is-saying");
    }, 1400);
  }

  function make(name, iconName, onClick) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "sketch-ctl";
    b.innerHTML = icon(iconName);
    var lbl = document.createElement("span");
    lbl.className = "sketch-ctl-label";
    lbl.textContent = name;
    b.appendChild(lbl);
    b.addEventListener("click", function () { onClick(b); });
    return b;
  }

  function build(animates) {
    var css = document.createElement("style");
    css.textContent = [
      ".sketch-ctls{position:fixed;right:12px;bottom:12px;z-index:9999;",
      "  display:flex;gap:8px;font:600 13px/1 -apple-system,BlinkMacSystemFont,",
      "  'Segoe UI',sans-serif}",
      /* 40 square: WCAG 2.5.8 asks for 24, and these sit over a moving
         picture where a small target is harder to hit than its size says */
      ".sketch-ctl{display:inline-flex;align-items:center;min-width:40px;",
      "  min-height:40px;padding:9px;box-sizing:border-box;color:#fff;",
      "  background:#1a1a1a;border:1px solid #fff;border-radius:8px;",
      "  cursor:pointer;opacity:.72;transition:opacity .18s ease}",
      ".sketch-ctl svg{width:20px;height:20px;display:block;fill:currentColor;",
      "  flex:0 0 auto}",
      /* The name is always in the accessibility tree; it is only the sight of
         it that is held back. max-width, not display:none, for that reason. */
      ".sketch-ctl-label{max-width:0;overflow:hidden;white-space:nowrap;",
      "  opacity:0;transition:max-width .18s ease,opacity .18s ease,",
      "  margin-left .18s ease}",
      ".sketch-ctl:hover,.sketch-ctl:focus-visible{opacity:1}",
      ".sketch-ctl:hover .sketch-ctl-label,",
      ".sketch-ctl:focus-visible .sketch-ctl-label,",
      ".sketch-ctl.is-saying .sketch-ctl-label{max-width:11ch;opacity:1;",
      "  margin-left:8px}",
      ".sketch-ctl.is-saying{opacity:1}",
      /* a dark halo, so the ring holds against a white sketch as well as a
         black one */
      ".sketch-ctl:focus-visible{outline:3px solid #ffbf47;outline-offset:2px;",
      "  box-shadow:0 0 0 6px rgba(0,0,0,.6)}",
      "@media (prefers-reduced-motion:reduce){.sketch-ctl,",
      "  .sketch-ctl-label{transition:none}}",
      /* What the sketch answers to: icons at the bottom left, and the words
         above them. Not controls -- these press nothing. The chips carry
         their own dark ground because what is behind them is the sketch and
         could be any colour at all. */
      ".sketch-does{position:fixed;left:12px;bottom:12px;z-index:9999;",
      "  display:flex;gap:5px}",
      ".sketch-does-item{display:inline-flex;align-items:center;gap:3px;",
      "  min-height:32px;padding:5px 6px;box-sizing:border-box;color:#fff;",
      "  background:#1a1a1a;border:1px solid rgba(255,255,255,.42);",
      "  border-radius:6px;opacity:.72;transition:opacity .18s ease}",
      ".sketch-does:hover .sketch-does-item{opacity:1}",
      ".sketch-does-item svg{width:21px;height:21px;display:block;",
      "  fill:currentColor;flex:0 0 auto}",
      /* a key is one character wide, so the cap can hold the key itself */
      /* The cap's ground is light enough to read as a cap and dark enough
         to keep the letter legible: at .18 the letter measured 4.43:1 over a
         white sketch, which is under the 4.5 1.4.3 asks for. At .14 it is
         4.87:1 over white and 7.22:1 over black. */
      ".sketch-does-item kbd{font:600 12px/1 -apple-system,BlinkMacSystemFont,",
      "  'Segoe UI',sans-serif;min-width:1.1em;padding:3px 4px;",
      "  text-align:center;color:#fff;background:rgba(255,255,255,.14);",
      "  border:1px solid rgba(255,255,255,.7);border-bottom-width:2px;",
      "  border-radius:3px}",
      /* The words are in the page at all times and only invisible, by
         opacity: a screen reader is given every line whether the panel is
         open or not. */
      ".sketch-does-panel{position:fixed;left:12px;bottom:56px;z-index:9999;",
      "  margin:0;max-width:42ch;list-style:none;padding:8px 11px;color:#fff;",
      "  background:rgba(10,10,10,.94);border:1px solid rgba(255,255,255,.35);",
      "  border-radius:7px;font:400 13px/1.45 -apple-system,",
      "  BlinkMacSystemFont,'Segoe UI',sans-serif;",
      "  opacity:0;pointer-events:none;transition:opacity .18s ease}",
      ".sketch-does-panel li+li{margin-top:3px}",
      ".sketch-does-panel.is-open{opacity:1}",
      "@media (prefers-reduced-motion:reduce){.sketch-does-item,",
      "  .sketch-does-panel{transition:none}}",
      "@media print{.sketch-ctls,.sketch-does,.sketch-does-panel{display:none}}"
    ].join("");
    document.head.appendChild(css);

    var box = document.createElement("div");
    box.className = "sketch-ctls";

    box.appendChild(make("Save frame", "save", saveFrame));

    if (animates) {
      holdBtn = make("Pause", "pause", function () { running ? hold() : release(); });
      holdLabel = holdBtn.querySelector(".sketch-ctl-label");
      box.appendChild(holdBtn);
      label();
    }

    document.body.appendChild(box);
    ctls = box;
    hints();
  }

  /* ---- what the sketch answers to ----------------------------------------
   * The same list the figure's bar draws in the dissertation, read from the
   * registry the thesis already keeps, so that a sketch on its own page says
   * what it answers to without the list being written down twice. The name
   * is the folder this page is in. If the registry cannot be read -- opened
   * from a file:// path, say -- there is simply no row, and nothing else
   * about the page changes. */
  var ctls = null;

  function hints() {
    // Inside a figure the dissertation's own bar already draws this list, and
    // two copies of it over one sketch is two copies. On its own page, where
    // there is no bar, this is the only place it could be said.
    try { if (window.self !== window.top) return; } catch (e) { return; }
    var parts = location.pathname.split("/").filter(Boolean);
    var name = parts.pop() || "";
    if (name.indexOf(".") >= 0) name = parts.pop() || "";
    if (!name) return;
    fetch("../sketches.json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var spec = j && j.sketches && j.sketches[name];
        var lines = (spec && spec.does) || [];
        if (lines.length) drawHints(lines);
      })
      .catch(function () {});
  }

  function drawHints(lines) {
    var row = document.createElement("div");
    row.className = "sketch-does";
    row.setAttribute("aria-hidden", "true");   // an icon is a picture of a word

    var panel = document.createElement("ul");
    panel.className = "sketch-does-panel";
    panel.setAttribute("aria-label", "what you can do here");

    lines.forEach(function (line) {
      var at = line.indexOf(":");
      var raw = (at < 0 ? line : line.slice(0, at)).trim();
      var gesture = raw.toLowerCase();
      var item = document.createElement("span");
      item.className = "sketch-does-item";
      // read off the raw gesture, so the cap carries the key as written
      var keys = /^keys?\b\s*(.*)$/i.exec(raw);
      if (keys) {
        var which = keys[1].trim();
        var caps = which.toLowerCase() === "arrows" ? ARROWS : which ? [which] : [];
        if (caps.length) {
          caps.forEach(function (c) {
            var cap = document.createElement("kbd");
            cap.textContent = c;
            item.appendChild(cap);
          });
        } else {
          item.innerHTML = icon("keys");
        }
      } else if (ICON[gesture]) {
        item.innerHTML = icon(gesture);
      } else {
        item.textContent = gesture;
      }
      row.appendChild(item);

      var li = document.createElement("li");
      li.textContent = line;
      panel.appendChild(li);
    });

    var open = function (yes) { panel.classList.toggle("is-open", yes); };
    row.addEventListener("mouseenter", function () { open(true); });
    row.addEventListener("mouseleave", function () { open(false); });
    if (ctls) {
      ctls.addEventListener("focusin", function () { open(true); });
      ctls.addEventListener("focusout", function () { open(false); });
    }

    document.body.appendChild(row);
    document.body.appendChild(panel);
  }

  function animated() {
    return instances.some(function (i) {
      try { return typeof i.isLooping !== "function" || i.isLooping(); } catch (e) { return true; }
    });
  }

  // Give the sketch time to set up and decide whether it animates at all.
  setTimeout(function () {
    if (!instances.length) return;
    var animates = animated();
    build(animates);
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
    if (animates && still && still.matches) hold();
  }, 1500);
}());
