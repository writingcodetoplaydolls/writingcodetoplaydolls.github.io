/* =============================================================================
 *  Sway and Breathing
 *
 *  The normal modes of a chain of N ions in a harmonic trap. The equilibrium
 *  is found by Newton's method on the trap-plus-Coulomb energy; the modes are
 *  the eigenvectors of its Hessian, and their frequencies, in units of the trap
 *  frequency, the square roots of its eigenvalues (James, Appl. Phys. B 66,
 *  181, 1998). The centre-of-mass mode is always 1 and the breathing mode
 *  always sqrt(3), for any N.
 *
 *  Plain canvas and WebAudio: no p5, no fonts, nothing fetched. Written for the
 *  web, not ported from Processing. The window is a figure in a page of prose,
 *  so it has its own Pause (WCAG 2.2.2), which also suspends the sound, and it
 *  holds still under prefers-reduced-motion until asked to play.
 * ========================================================================== */
(() => {
  "use strict";

  // ---------- physics: equilibrium and normal modes ----------
  function equilibrium(N) {
    let u = Array.from({ length: N }, (_, i) => (i - (N - 1) / 2) * 1.4);
    for (let it = 0; it < 200; it++) {
      const g = u.map((ui, i) => { let f = ui; for (let j = 0; j < N; j++) if (j !== i) { const d = ui - u[j]; f -= Math.sign(d) / (d * d); } return f; });
      const dx = solve(hessian(u), g); let mx = 0;
      for (let i = 0; i < N; i++) { u[i] -= dx[i]; mx = Math.max(mx, Math.abs(dx[i])); }
      if (mx < 1e-13) break;
    }
    return u;
  }
  function solve(A, b) { // Gaussian elimination with partial pivoting
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map((r, i) => r[n] / r[i]);
  }
  function hessian(u) {
    const N = u.length, A = Array.from({ length: N }, () => new Array(N).fill(0));
    for (let i = 0; i < N; i++) { let s = 1; for (let k = 0; k < N; k++) if (k !== i) { const w = 2 / Math.pow(Math.abs(u[i] - u[k]), 3); s += w; A[i][k] = -w; } A[i][i] = s; }
    return A;
  }
  function jacobi(A) { // symmetric eigen-decomposition by Jacobi rotations
    const n = A.length, a = A.map(r => r.slice()), V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => +(i === j)));
    for (let sweep = 0; sweep < 100; sweep++) {
      let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
      if (off < 1e-22) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-14) continue;
        const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]), c = Math.cos(th), s = Math.sin(th);
        for (let k = 0; k < n; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
        for (let k = 0; k < n; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
        for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
      }
    }
    const modes = a.map((_, i) => ({ w: Math.sqrt(Math.max(a[i][i], 0)), e: V.map(r => r[i]) }));
    modes.sort((x, y) => x.w - y.w);
    for (const m of modes) { const k = m.e.reduce((s, v, i) => s + v * i, 0) >= 0 ? 1 : -1; m.e = m.e.map(v => v * k); if (m.e[m.e.length - 1] < 0) m.e = m.e.map(v => -v); }
    return modes;
  }
  const NAMES = ['sway', 'breathing', 'third', 'fourth', 'fifth', 'sixth', 'seventh'];
  const TRAP_HZ = 110; // the trap frequency, as a tone: the sway plays A2
  const NOTE = f => { const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']; const n = Math.round(12 * Math.log2(f / 440)) + 57; return names[((n % 12) + 12) % 12] + Math.floor(n / 12); };
  const nodesOf = m => m.e.filter(v => Math.abs(v) < 1e-6).length;

  // ---------- state ----------
  let N = 5, u, modes, sel = 0, amp = 0.45, weights = null, leak = 0;
  let t0 = performance.now(), paused = false, pauseAt = 0;
  const ZPT = 0.012; // zero-point jitter: a small tremble that never damps
  const jit = new Array(7).fill(0), jitT = new Array(7).fill(0);
  const envelope = tau => Math.exp(-leak * tau);
  function excite() { t0 = performance.now(); if (paused) pauseAt = t0; }

  const $ = id => document.getElementById(id);
  function build() {
    u = equilibrium(N); modes = jacobi(hessian(u)); if (sel >= N) sel = 0; weights = null;
    const box = $('modes'); box.querySelectorAll('button').forEach(b => b.remove());
    modes.forEach((m, i) => {
      const b = document.createElement('button');
      b.innerHTML = `${NAMES[i]}<span class="w">${m.w.toFixed(3)}</span>`;
      b.title = `${NAMES[i]}: ${m.w.toFixed(3)} times the trap frequency, ${nodesOf(m)} node${nodesOf(m) === 1 ? '' : 's'}`;
      b.onclick = () => { sel = i; weights = null; excite(); refresh(); if (audio) retune(); };
      box.appendChild(b);
    });
    refresh();
  }
  function refresh() {
    document.querySelectorAll('#modes button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === sel && !weights)));
    const cap = $('caption'), m = modes[sel], f = TRAP_HZ * m.w, tone = `${f.toFixed(0)} Hz, near ${NOTE(f)}`;
    if (weights) {
      const tot = weights.reduce((s, w) => s + w * w, 0);
      cap.innerHTML = `<b>Plucked.</b> One ion pushed, every mode answering at once. The push fell into ` + modes.map((_, i) => `${NAMES[i]} ${(100 * weights[i] * weights[i] / tot).toFixed(0)}%`).join(', ') + `. A plucked chain has a timbre.`;
    } else if (sel === 0) {
      cap.innerHTML = `<b>Sway.</b> The whole chain slides as one body. The spacings never change, so only the trap pulls back, and the frequency is exactly the trap frequency for any number of ions. Tone ${tone}.`;
    } else if (sel === 1) {
      cap.innerHTML = `<b>Breathing.</b> The chain stretches and squeezes about its centre: the end ions move most and the centre ${N % 2 ? 'ion stands still' : 'pair barely moves'}. Exactly √3 times the trap frequency for any number of ions. Tone ${tone}.`;
    } else {
      const k = nodesOf(m);
      cap.innerHTML = `<b>${NAMES[sel][0].toUpperCase() + NAMES[sel].slice(1)} mode.</b> Neighbours move against each other. Each higher mode adds a node and costs more energy, so it rings higher: ${k} node${k === 1 ? '' : 's'}, ${m.w.toFixed(3)} times the trap frequency. Tone ${tone}.`;
    }
  }

  // ---------- drawing ----------
  const cv = $('c'), ctx = cv.getContext('2d');
  function fit() {
    const r = cv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(r.width * d)), h = Math.max(2, Math.round(r.height * d));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  }
  if (window.ResizeObserver) new ResizeObserver(fit).observe(cv.parentElement); else addEventListener('resize', fit);
  fit();

  function positions(tau) {
    const env = envelope(tau);
    for (let i = 0; i < N; i++) { jitT[i] += 0.11; jit[i] = ZPT * (Math.sin(jitT[i] * 7.3 + i) * 0.6 + Math.sin(jitT[i] * 11.9 + 2 * i) * 0.4); }
    if (weights) return u.map((ui, i) => ui + jit[i] + env * amp * modes.reduce((s, m, k) => s + weights[k] * m.e[i] * Math.cos(m.w * tau), 0));
    const m = modes[sel], norm = Math.max(...m.e.map(Math.abs));
    return u.map((ui, i) => ui + jit[i] + env * amp * (m.e[i] / norm) * Math.cos(m.w * tau));
  }
  const INK = '#b6b2a8', AMBER = '#E1903E', PERI = '#6777B6', ROSE = '#D17089';
  function draw(now) {
    const W = cv.width, H = cv.height, s = W / 1600;
    const tau = ((paused ? pauseAt : now) - t0) / 1000 * 2.2;
    ctx.clearRect(0, 0, W, H);
    const m0 = W * 0.04, span = (u[N - 1] - u[0]) + 2.6, sx = x => W / 2 + x / span * (W - 2 * m0), yChain = H * 0.40;
    const fs = Math.max(9, Math.min(24 * s, H * 0.05));
    ctx.font = `500 ${fs}px "Segoe UI", system-ui, sans-serif`; ctx.textBaseline = 'alphabetic';
    // the trap: a parabola
    ctx.beginPath(); ctx.strokeStyle = 'rgba(146,162,166,.35)'; ctx.lineWidth = Math.max(1, 2.5 * s);
    for (let px = m0; px <= W - m0; px += 4) { const x = (px - W / 2) / (W - 2 * m0) * span; const y = yChain + H * 0.09 - 0.5 * x * x * H * 0.066; px === m0 ? ctx.moveTo(px, y) : ctx.lineTo(px, y); }
    ctx.stroke();
    // the resting chain, as ticks
    ctx.strokeStyle = 'rgba(146,162,166,.3)'; ctx.lineWidth = Math.max(1, 1.5 * s);
    u.forEach(ui => { ctx.beginPath(); ctx.moveTo(sx(ui), yChain - H * 0.07); ctx.lineTo(sx(ui), yChain + H * 0.07); ctx.stroke(); });
    // the ions
    const z = positions(tau), R = Math.max(14, W * 0.03), r = Math.max(3, W * 0.0075);
    z.forEach((zi, i) => {
      const x = sx(zi);
      const g = ctx.createRadialGradient(x, yChain, r * 0.3, x, yChain, R);
      g.addColorStop(0, 'rgba(226,228,255,.95)'); g.addColorStop(0.25, 'rgba(103,119,182,.5)'); g.addColorStop(1, 'rgba(103,119,182,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, yChain, R, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f3f0fa'; ctx.beginPath(); ctx.arc(x, yChain, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(225,144,62,.6)'; ctx.lineWidth = Math.max(1.5, 3.5 * s); ctx.beginPath(); ctx.moveTo(sx(u[i]), yChain); ctx.lineTo(x, yChain); ctx.stroke();
    });
    // the mode shape, as bars
    const yBase = H * 0.80, bh = H * 0.14, bw = Math.max(6, W * 0.015);
    ctx.strokeStyle = 'rgba(146,162,166,.3)'; ctx.lineWidth = Math.max(1, 1.5 * s); ctx.beginPath(); ctx.moveTo(m0, yBase); ctx.lineTo(W - m0, yBase); ctx.stroke();
    ctx.fillStyle = INK; ctx.textAlign = 'left';
    ctx.fillText(weights ? 'displacement now, per ion' : 'mode shape: how far each ion moves', m0, yBase - bh - fs * 0.8);
    ctx.textAlign = 'right'; ctx.fillText('right →', W - m0, yBase - bh - fs * 0.8);
    const shape = weights ? z.map((zi, i) => zi - u[i]) : modes[sel].e.slice();
    const nm = Math.max(...shape.map(Math.abs)) || 1;
    shape.forEach((v, i) => {
      const x = sx(u[i]), h = v / nm * bh;
      if (!weights && Math.abs(v) < 1e-6) { ctx.fillStyle = ROSE; ctx.beginPath(); ctx.arc(x, yBase, bw * 0.6, 0, Math.PI * 2); ctx.fill(); ctx.textAlign = 'center'; ctx.fillText('node', x, yBase + fs * 1.5); return; }
      ctx.fillStyle = v >= 0 ? AMBER : PERI; ctx.fillRect(x - bw / 2, Math.min(yBase, yBase - h), bw, Math.abs(h));
    });
    // the leak
    const env = envelope(tau), energy = env * env;
    ctx.textAlign = 'right'; ctx.fillStyle = leak > 0 ? AMBER : INK;
    ctx.fillText(leak > 0 ? `energy left ${(100 * energy).toFixed(energy < 0.01 ? 1 : 0)}%` : 'sealed: no energy leaves', W - m0, fs * 1.6);
    ctx.textAlign = 'left';
    if (audio && !paused) { const t = audio.currentTime; oscs.forEach(o => o.gn.gain.setTargetAtTime(Math.max(0.0001, o.base * env), t, 0.04)); }
    requestAnimationFrame(draw);
  }

  // ---------- sound ----------
  let audio = null, oscs = [];
  function retune() {
    oscs.forEach(o => o.o.stop()); oscs = []; const t = audio.currentTime;
    const list = weights ? modes.map((m, k) => ({ f: TRAP_HZ * m.w, g: Math.abs(weights[k]) })) : [{ f: TRAP_HZ * modes[sel].w, g: 1 }];
    const tot = list.reduce((s, x) => s + x.g, 0);
    list.forEach(({ f, g }) => {
      const o = audio.createOscillator(), gn = audio.createGain(); o.type = 'sine'; o.frequency.value = f;
      gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(0.22 * g / tot, t + 0.05);
      o.connect(gn); gn.connect(audio.destination); o.start(t); oscs.push({ o, gn, base: 0.22 * g / tot });
    });
  }
  $('hear').onclick = e => {
    try {
      if (!audio) { audio = new (window.AudioContext || window.webkitAudioContext)(); retune(); if (paused) audio.suspend(); e.currentTarget.setAttribute('aria-pressed', 'true'); }
      else { audio.close(); audio = null; oscs = []; e.currentTarget.setAttribute('aria-pressed', 'false'); }
    } catch (err) { $('caption').textContent = 'Sound could not start in this viewer.'; }
  };

  // ---------- controls ----------
  $('n').oninput = e => { N = +e.target.value; $('nval').textContent = N; build(); if (audio) retune(); };
  $('amp').oninput = e => { amp = 0.1 + e.target.value / 100 * 0.7; };
  $('pluck').onclick = () => { const d = new Array(N).fill(0); d[N - 1] = 1; weights = modes.map(m => m.e.reduce((s, v, i) => s + v * d[i], 0)); excite(); refresh(); if (audio) retune(); };
  $('strike').onclick = () => { excite(); if (audio) retune(); };
  $('leak').oninput = e => { const v = e.target.value / 100; leak = v * v * 1.6; $('leakval').textContent = leak === 0 ? 'sealed' : leak < 0.2 ? 'slow' : leak < 0.8 ? 'steady' : 'fast'; excite(); };
  function setPaused(p) {
    paused = p;
    if (paused) pauseAt = performance.now(); else t0 += performance.now() - pauseAt;
    const b = $('pause'); b.setAttribute('aria-pressed', String(paused)); b.textContent = paused ? 'Play' : 'Pause';
    if (audio) (paused ? audio.suspend() : audio.resume());
  }
  $('pause').onclick = () => setPaused(!paused);
  // Held still until asked, if the reader's system asks for reduced motion.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) setPaused(true);

  build(); requestAnimationFrame(draw);
})();
