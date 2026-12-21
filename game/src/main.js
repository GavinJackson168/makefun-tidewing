// Tidewing Courier — a golden-hour seaplane mail run over a low-poly archipelago.
// Fly the eight golden rings in order, then splash down gently in the buoyed bay.
// Canvas 2D with a hand-rolled perspective projection; no libraries, no network.
// Controls: WASD / arrows pitch & bank, Shift/Ctrl throttle, mouse drag to steer,
// Space boost, P pause, R restart, M mute.  ?demo=1 = autopilot attract mode.
'use strict';

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const DEMO = params.has('demo') || params.has('shot');
const SHOT = Number(params.get('shot') || 0);

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function angWrap(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
// Deterministic hash noise so the archipelago is the same every flight.
function hash2(x, z) {
  let n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
function valueNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(hash2(xi, zi), hash2(xi + 1, zi), u),
              lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u), v);
}
function fbm(x, z) {
  return valueNoise(x, z) * 0.55 + valueNoise(x * 2.13, z * 2.13) * 0.28 +
         valueNoise(x * 4.7, z * 4.7) * 0.17;
}

// ---- World: islands as gaussians + noise, one volcano, sea level y=0 ----
const WORLD = 12000; // metres, centred on origin
const ISLANDS = [
  // x, z, radius, height
  [-1500, -600, 1500, 150], [900, 700, 1250, 120], [2600, -1500, 1100, 95],
  [-2900, 1500, 1200, 105], [300, 2900, 1350, 130], [-800, -2900, 1150, 90],
  [3300, 1900, 900, 70], [-3600, -1900, 950, 75], [1500, -3300, 850, 60],
];
const VOLCANO = { x: 300, z: 2900, r: 1050, h: 430 };
function rawHeight(x, z) {
  let h = -26;
  for (const [ix, iz, ir, ih] of ISLANDS) {
    const d2 = ((x - ix) ** 2 + (z - iz) ** 2) / (ir * ir);
    if (d2 < 4) h += ih * Math.exp(-d2 * 1.6);
  }
  const vd = Math.hypot(x - VOLCANO.x, z - VOLCANO.z) / VOLCANO.r;
  if (vd < 2.2) {
    h += VOLCANO.h * Math.exp(-vd * vd * 2.4);
    if (vd < 0.22) h -= 95 * (1 - vd / 0.22); // crater bowl
  }
  const land = clamp((h + 10) / 60, 0, 1);
  h += (fbm(x / 620, z / 620) - 0.5) * 98 * land;
  h += (fbm(x / 150, z / 150) - 0.5) * 19 * land;
  return h;
}
// Precomputed heightmap + bilinear sampling keeps the mesh cheap per frame.
const HM_N = 320, hm = new Float32Array(HM_N * HM_N);
for (let j = 0; j < HM_N; j++) for (let i = 0; i < HM_N; i++) {
  hm[j * HM_N + i] = rawHeight((i / (HM_N - 1) - 0.5) * WORLD, (j / (HM_N - 1) - 0.5) * WORLD);
}
function groundH(x, z) {
  const fx = clamp((x / WORLD + 0.5) * (HM_N - 1), 0, HM_N - 1.001);
  const fz = clamp((z / WORLD + 0.5) * (HM_N - 1), 0, HM_N - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const a = hm[j * HM_N + i], b = hm[j * HM_N + i + 1];
  const c = hm[(j + 1) * HM_N + i], d = hm[(j + 1) * HM_N + i + 1];
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

// Village on the shore of the big south-west island; lighthouse on its point.
const VILLAGE = { x: -2350, z: 250 };
const LIGHTHOUSE = { x: -3050, z: -150 };
const houses = [];
for (let i = 0; i < 46; i++) {
  const a = hash2(i, 7) * TAU, r = 60 + hash2(i, 13) * 430;
  const x = VILLAGE.x + Math.cos(a) * r, z = VILLAGE.z + Math.sin(a) * r * 0.72;
  const h = groundH(x, z);
  if (h < 3 || h > 55) continue;
  houses.push({ x, z, y: h, w: 16 + hash2(i, 3) * 14, d: 14 + hash2(i, 5) * 12,
                hgt: 11 + hash2(i, 9) * 13, rot: hash2(i, 11) * Math.PI,
                wall: ['#f3e2c7', '#e8b4a0', '#f7f0dc', '#d9e6dd', '#f2cf9e'][i % 5],
                roof: ['#b5523c', '#8c4a3a', '#c96f4a', '#7a5a48'][i % 4] });
}
// Pine forest scattered where the land is gentle.
const trees = [];
for (let i = 0; i < 5200 && trees.length < 1500; i++) {
  const x = (hash2(i, 21) - 0.5) * 9500, z = (hash2(i, 23) - 0.5) * 9500;
  const h = groundH(x, z);
  if (h < 6 || h > 190) continue;
  if (Math.abs(groundH(x + 30, z) - h) > 16) continue;
  trees.push({ x, z, y: h, s: 0.75 + hash2(i, 27) * 0.9, tone: hash2(i, 29) });
}
// Sailboats drifting on the bays.
const boats = [];
for (let i = 0; i < 26; i++) {
  const x = (hash2(i, 31) - 0.5) * 8000, z = (hash2(i, 33) - 0.5) * 8000;
  if (groundH(x, z) > -8) continue;
  boats.push({ x, z, rot: hash2(i, 35) * TAU, drift: 0.6 + hash2(i, 37) });
}
// Clouds: soft billboard clusters at cruising height.
const clouds = [];
for (let i = 0; i < 90; i++) {
  clouds.push({ x: (hash2(i, 41) - 0.5) * 11000, z: (hash2(i, 43) - 0.5) * 11000,
                y: 330 + hash2(i, 45) * 260, s: 130 + hash2(i, 47) * 260, seed: i });
}

// ---- Course: eight rings over the prettiest water, then the landing bay ----
const RING_R = 30;
const ringDefs = [
  [-1500, 150, -1750], [-2350, 130, -650], [-2950, 185, 650], [-1500, 230, 1450],
  [150, 300, 2050], [1250, 210, 950], [2050, 165, -250], [950, 140, -1350],
];
const rings = ringDefs.map(([x, y, z], i) => {
  const prev = i === 0 ? [-1150, 165, -2750] : ringDefs[i - 1];
  const dx = x - prev[0], dz = z - prev[2], m = Math.hypot(dx, dz) || 1;
  return { x, y, z, nx: dx / m, nz: dz / m, passed: false };
});
const BAY = { x: 550, z: -2250, w: 150, len: 640, heading: Math.PI }; // splashdown lane
const START = { x: -1150, y: 165, z: -2750, heading: Math.atan2(-350, 1000) };

// ---- Game state ----
const G = {
  mode: DEMO ? 'flying' : 'title', // title | flying | paused | done | crashed
  t: 0, score: 0, ringIdx: 0, message: '', messageT: 0,
  plane: null, particles: [], trail: [], best: Number(localStorage.getItem('tidewing-best') || 0),
};
function resetPlane(x, y, z, heading) {
  G.plane = { x, y, z, heading, pitch: 0, bank: 0, speed: 52, throttle: 0.72,
              vy: 0, prop: 0, prevRingSide: 0 };
}
function newRun() {
  rings.forEach(r => r.passed = false);
  G.ringIdx = 0; G.score = 0; G.t = 0; G.particles = []; G.trail = [];
  resetPlane(START.x, START.y, START.z, START.heading);
  G.mode = 'flying';
  say('Follow the gold ring — 8 to go, then splash down in the bay');
}
function say(msg) { G.message = msg; G.messageT = 4.2; }
// Screenshot / attract presets: scenic framings with the autopilot flying.
const SHOTS = [
  null,
  { x: -1670, y: 150, z: -2060, heading: Math.atan2(170, 310), ring: 0 },
  { x: -3280, y: 112, z: -380, heading: Math.atan2(930, 270), ring: 1 },
  { x: -700, y: 315, z: 820, heading: Math.atan2(850, 1230), ring: 4 },
  { x: 550, y: 58, z: -1380, heading: Math.PI, ring: 8 },
];
if (SHOT >= 1 && SHOT <= 4) {
  const s = SHOTS[SHOT];
  rings.forEach((r, i) => r.passed = i < s.ring);
  G.ringIdx = s.ring; G.score = s.ring * 1000; G.t = 96 + s.ring * 31;
  resetPlane(s.x, s.y, s.z, s.heading);
  G.plane.speed = 56;
} else if (DEMO) {
  newRun();
} else {
  resetPlane(START.x, START.y, START.z, START.heading);
}

// ---- Input ----
const keys = {};
let mouseSteer = null;
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (G.mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) { startAudio(); newRun(); }
  else if ((G.mode === 'done' || G.mode === 'crashed') && e.code === 'KeyR') newRun();
  else if (e.code === 'KeyR' && G.mode === 'flying') newRun();
  else if (e.code === 'KeyP') G.mode = G.mode === 'paused' ? 'flying' : (G.mode === 'flying' ? 'paused' : G.mode);
  else if (e.code === 'KeyM') toggleMute();
});
addEventListener('keyup', e => keys[e.code] = false);
canvas.addEventListener('pointerdown', e => {
  startAudio();
  if (G.mode === 'title') { newRun(); return; }
  if (G.mode === 'done' || G.mode === 'crashed') { newRun(); return; }
  mouseSteer = { x: e.clientX, y: e.clientY };
});
addEventListener('pointermove', e => { if (mouseSteer) { mouseSteer.dx = e.clientX - mouseSteer.x; mouseSteer.dy = e.clientY - mouseSteer.y; } });
addEventListener('pointerup', () => mouseSteer = null);

// ---- Audio: engine hum + wind + chimes, all synthesised ----
let AC = null, engineOsc = null, engineGain = null, windGain = null, muted = false;
function startAudio() {
  if (AC || DEMO) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filt).connect(engineGain).connect(AC.destination); engineOsc.start();
    const buf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = AC.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const nf = AC.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 900;
    windGain = AC.createGain(); windGain.gain.value = 0;
    noise.connect(nf).connect(windGain).connect(AC.destination); noise.start();
  } catch { AC = null; }
}
function toggleMute() { muted = !muted; if (engineGain) engineGain.gain.value = 0; if (windGain) windGain.gain.value = 0; }
function chime(notes) {
  if (!AC || muted) return;
  notes.forEach((f, i) => {
    const o = AC.createOscillator(), g = AC.createGain(), t0 = AC.currentTime + i * 0.11;
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.16, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
    o.connect(g).connect(AC.destination); o.start(t0); o.stop(t0 + 0.55);
  });
}

// ---- Flight model ----
function targetPoint() {
  if (G.ringIdx < rings.length) { const r = rings[G.ringIdx]; return { x: r.x, y: r.y, z: r.z }; }
  return { x: BAY.x, y: 26, z: BAY.z };
}
function autopilot(dt) {
  const p = G.plane, tgt = targetPoint();
  // Aim slightly before the ring so the crossing is centred, then at the bay lane.
  let tx = tgt.x, tz = tgt.z, ty = tgt.y;
  if (G.ringIdx < rings.length) { const r = rings[G.ringIdx]; tx -= r.nx * 60; tz -= r.nz * 60; }
  const want = Math.atan2(tx - p.x, tz - p.z);
  const err = angWrap(want - p.heading);
  const bankWant = clamp(err * 1.5, -0.85, 0.85);
  p.bank = lerp(p.bank, bankWant, 1 - Math.exp(-dt * 2.2));
  const dist = Math.hypot(tgt.x - p.x, tgt.z - p.z);
  const pitchWant = clamp(Math.atan2(ty - p.y, Math.max(dist, 120)), -0.32, 0.3);
  p.pitch = lerp(p.pitch, pitchWant, 1 - Math.exp(-dt * 1.8));
  p.throttle = lerp(p.throttle, G.ringIdx >= rings.length && dist < 900 ? 0.42 : 0.78, dt);
}
function burst(x, y, z, colors, n, spread) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, s = (0.3 + Math.random()) * spread;
    G.particles.push({ x, y, z, vx: Math.cos(a) * s, vy: Math.random() * spread * 0.7,
                       vz: Math.sin(a) * s, life: 1.1 + Math.random() * 0.7,
                       color: colors[i % colors.length], size: 2 + Math.random() * 3 });
  }
}
function finishRun(kind, detail) {
  const p = G.plane;
  if (kind === 'landed') {
    const timeBonus = Math.max(0, 2400 - Math.floor(G.t) * 8);
    G.score += timeBonus;
    G.mode = 'done';
    if (G.score > G.best) { G.best = G.score; localStorage.setItem('tidewing-best', String(G.best)); }
    say(detail + '  Time bonus +' + timeBonus);
    chime([523, 659, 784, 1047]);
    burst(p.x, 4, p.z, ['#ffffff', '#bfe9f5', '#ffd76a'], 90, 26);
  } else {
    G.mode = 'crashed';
    say(detail);
    chime([196, 147]);
    burst(p.x, Math.max(p.y, 2), p.z, ['#ffffff', '#ffb27a', '#8a97a3'], 80, 30);
  }
}
function update(dt) {
  const p = G.plane;
  G.messageT = Math.max(0, G.messageT - dt);
  for (const pt of G.particles) {
    pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt; pt.vy -= 22 * dt;
  }
  G.particles = G.particles.filter(pt => pt.life > 0);
  if (G.mode !== 'flying' && G.mode !== 'title') return;
  if (G.mode === 'flying') G.t += dt;

  if (DEMO || G.mode === 'title') autopilot(dt);
  else {
    const rollIn = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
    const pitchIn = (keys.ArrowDown || keys.KeyS ? 1 : 0) - (keys.ArrowUp || keys.KeyW ? 1 : 0);
    let bankWant = rollIn * 0.95, pitchWant = pitchIn * 0.42;
    if (mouseSteer && mouseSteer.dx !== undefined) {
      bankWant = clamp(mouseSteer.dx / 160, -1, 1) * 0.95;
      pitchWant = clamp(mouseSteer.dy / 160, -1, 1) * 0.42;
    }
    p.bank = lerp(p.bank, bankWant, 1 - Math.exp(-dt * 3.2));
    p.pitch = lerp(p.pitch, pitchWant, 1 - Math.exp(-dt * 2.6));
    if (keys.ShiftLeft || keys.ShiftRight) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
    if (keys.ControlLeft || keys.ControlRight) p.throttle = clamp(p.throttle - dt * 0.55, 0, 1);
  }
  const boost = keys.Space && G.mode === 'flying' ? 1.35 : 1;
  const targetSpeed = (24 + p.throttle * 58) * boost - Math.sin(p.pitch) * 26;
  p.speed = lerp(p.speed, targetSpeed, 1 - Math.exp(-dt * 0.55));
  if (p.speed < 25 && p.pitch > -0.1) p.pitch = lerp(p.pitch, -0.28, dt * 1.6); // stall drop
  p.heading += Math.tan(p.bank) * 9.81 / Math.max(p.speed, 20) * dt * 2.1;
  const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
  p.vy = Math.sin(p.pitch) * p.speed;
  p.x += fx * Math.cos(p.pitch) * p.speed * dt;
  p.z += fz * Math.cos(p.pitch) * p.speed * dt;
  p.y += p.vy * dt;
  p.y = Math.min(p.y, 760);
  p.prop += dt * (14 + p.throttle * 46);
  // Soft world edge: nudge back toward the archipelago.
  const edge = Math.hypot(p.x, p.z);
  if (edge > 5600) { p.heading += angWrap(Math.atan2(-p.x, -p.z) - p.heading) * dt * 0.7; }

  // Contrail / spray trail.
  G.trail.push({ x: p.x - fx * 8, y: p.y - 1, z: p.z - fz * 8, life: 1.4 });
  if (G.trail.length > 90) G.trail.shift();
  for (const tr of G.trail) tr.life -= dt;
  G.trail = G.trail.filter(tr => tr.life > 0);
  if (p.y < 9 && groundH(p.x, p.z) < 0 && Math.random() < 0.8)
    burst(p.x, 1.5, p.z, ['#ffffff', '#cdeef7'], 3, 9);

  if (G.mode !== 'flying') return;
  // Ring crossing: sign change through the ring plane, inside the hoop.
  if (G.ringIdx < rings.length) {
    const r = rings[G.ringIdx];
    const side = (p.x - r.x) * r.nx + (p.z - r.z) * r.nz;
    if (G.plane.prevRingSide < 0 && side >= 0) {
      const radial = Math.hypot(p.x - r.x - side * r.nx, p.y - r.y, p.z - r.z - side * r.nz);
      if (radial < RING_R) {
        const centreBonus = Math.round(500 * (1 - radial / RING_R));
        G.score += 1000 + centreBonus;
        r.passed = true; G.ringIdx++; G.plane.prevRingSide = 0;
        burst(r.x, r.y, r.z, ['#ffd76a', '#fff3c4', '#7fe3c3'], 70, 30);
        chime([784, 1047]);
        say(G.ringIdx < rings.length
          ? 'Ring ' + G.ringIdx + ' of 8  +' + (1000 + centreBonus)
          : 'All rings! Splash down gently in the buoyed bay');
      }
    } else G.plane.prevRingSide = side;
  }
  // Touchdown / crash.
  const gh = groundH(p.x, p.z);
  if (p.y <= Math.max(gh, 0) + 2.2) {
    if (gh < -2) {
      const gentle = p.vy > -7 && Math.abs(p.bank) < 0.35 && p.speed < 58;
      if (!gentle) { finishRun('crash', 'Too hard a splash — the mail is soggy. Press R to retry'); return; }
      const inBay = Math.abs(p.x - BAY.x) < BAY.w && Math.abs(p.z - BAY.z) < BAY.len / 2;
      if (G.ringIdx >= rings.length) {
        G.score += inBay ? 1500 : 500;
        finishRun('landed', inBay ? 'Perfect splashdown in the bay! +1500' : 'Splashdown outside the buoys +500');
      } else {
        G.score += 250;
        finishRun('landed', 'Down safely, but ' + (rings.length - G.ringIdx) + ' rings unflown. Press R');
      }
    } else {
      finishRun('crash', 'That was land, not water. Press R to retry');
    }
  }
  if (AC && !muted) {
    engineOsc.frequency.value = 55 + p.throttle * 85;
    engineGain.gain.value = 0.028 + p.throttle * 0.05;
    windGain.gain.value = clamp((p.speed - 30) / 900, 0, 0.06);
  }
}

// ---- Rendering: chase camera, projected low-poly mesh ----
let cam = { x: 0, y: 0, z: 0, fx: 0, fz: 1, rx: 1, rz: 0, pitch: 0 };
const FOCAL = H * 0.95;
function setupCamera() {
  const p = G.plane;
  cam.fx = Math.sin(p.heading); cam.fz = Math.cos(p.heading);
  cam.rx = cam.fz; cam.rz = -cam.fx;
  cam.pitch = p.pitch * 0.5 - 0.045;
  cam.x = p.x - cam.fx * 30; cam.z = p.z - cam.fz * 30;
  cam.y = p.y + 8 - Math.sin(p.pitch) * 12;
}
function project(x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const cx = dx * cam.rx + dz * cam.rz;
  const cz0 = dx * cam.fx + dz * cam.fz;
  const sp = Math.sin(cam.pitch), cp = Math.cos(cam.pitch);
  const cy = dy * cp - cz0 * sp;
  const cz = cz0 * cp + dy * sp;
  if (cz < 4) return null;
  return { x: W / 2 + cx / cz * FOCAL, y: H / 2 - cy / cz * FOCAL, d: cz, s: FOCAL / cz };
}
function mixColor(a, b, t) {
  return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
}
const rgb = c => 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
// Golden-hour palette: warm sun from the west, teal sea, hazy distance.
const SUN_DIR = { x: -0.72, y: 0.34, z: 0.35 };
function terrainColor(h, slope, shade, dist, patch) {
  let c;
  if (h < 1.5) c = [232, 205, 150];            // sand
  else if (h < 26) c = [116, 176, 92];        // meadow
  else if (h < 95) c = [74, 138, 78];         // forest green
  else if (h < 185) c = [96, 128, 92];        // high scrub
  else if (h < 290) c = [128, 116, 104];      // rock
  else c = [226, 222, 216];                   // pale summit
  if (slope > 0.85 && h > 8) c = mixColor(c, [122, 106, 92], clamp((slope - 0.85) * 1.4, 0, 0.75));
  const lit = (0.66 + shade * 0.55) * (0.88 + patch * 0.26);
  c = [c[0] * lit, c[1] * lit, c[2] * lit];
  const fog = clamp((dist - 900) / 3400, 0, 0.82);
  return rgb(mixColor(c, [196, 214, 222], fog));
}
function waterColor(depth, x, z, dist, time) {
  const sparkle = 0.5 + 0.5 * Math.sin(x * 0.11 + z * 0.07 + time * 2.2) *
                        Math.sin(x * 0.023 - z * 0.031 - time * 1.3);
  let c = mixColor([64, 178, 190], [22, 96, 138], clamp(-depth / 26, 0, 1));
  c = mixColor(c, [255, 214, 150], Math.pow(sparkle, 8) * 0.38); // sun glitter
  const fog = clamp((dist - 900) / 3400, 0, 0.82);
  return rgb(mixColor(c, [196, 214, 222], fog));
}
function drawSky(time) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2e6ea8'); g.addColorStop(0.42, '#7fb6d4');
  g.addColorStop(0.68, '#f6cf9a'); g.addColorStop(0.8, '#f9e3bb'); g.addColorStop(1, '#f3d9ae');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Sun disc + glow, fixed in the west.
  const p = G.plane;
  const sunAz = Math.atan2(SUN_DIR.x, SUN_DIR.z);
  const rel = angWrap(sunAz - p.heading);
  if (Math.abs(rel) < 1.5) {
    const sx = W / 2 + Math.tan(rel) * FOCAL;
    const sy = H / 2 - (Math.atan2(SUN_DIR.y, 0.8) - cam.pitch) * FOCAL;
    const glow = ctx.createRadialGradient(sx, sy, 10, sx, sy, 330);
    glow.addColorStop(0, 'rgba(255,236,190,0.95)'); glow.addColorStop(0.25, 'rgba(255,205,130,0.45)');
    glow.addColorStop(1, 'rgba(255,205,130,0)');
    ctx.fillStyle = glow; ctx.fillRect(sx - 340, sy - 340, 680, 680);
    ctx.fillStyle = '#fff6da';
    ctx.beginPath(); ctx.arc(sx, sy, 34, 0, TAU); ctx.fill();
  }
  // Distant island silhouettes on the horizon.
  ctx.fillStyle = 'rgba(90,125,150,0.5)';
  for (let i = 0; i < 7; i++) {
    const az = i * 0.93 + 0.4, r2 = angWrap(az - p.heading);
    if (Math.abs(r2) > 1.2) continue;
    const bx = W / 2 + Math.tan(r2) * FOCAL, bw = 260 + hash2(i, 51) * 320, bh = 34 + hash2(i, 53) * 58;
    const by = H / 2 - cam.pitch * FOCAL + 26;
    ctx.beginPath();
    ctx.moveTo(bx - bw / 2, by); ctx.quadraticCurveTo(bx - bw * 0.18, by - bh, bx, by - bh * 0.82);
    ctx.quadraticCurveTo(bx + bw * 0.22, by - bh * 0.9, bx + bw / 2, by); ctx.closePath(); ctx.fill();
  }
  // Gulls wheeling near the village.
  ctx.strokeStyle = 'rgba(40,60,75,0.75)'; ctx.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    const a = time * 0.14 + i * 0.8, gx = VILLAGE.x + Math.cos(a) * (180 + i * 26);
    const gz = VILLAGE.z + Math.sin(a) * (180 + i * 26), gy = 120 + Math.sin(time + i) * 9 + i * 4;
    const s = project(gx, gy, gz);
    if (!s || s.d > 1600) continue;
    const w = clamp(s.s * 3.2, 3, 15), flap = Math.sin(time * 7 + i * 2) * w * 0.45;
    ctx.beginPath();
    ctx.moveTo(s.x - w, s.y - flap); ctx.quadraticCurveTo(s.x, s.y + w * 0.3, s.x + w, s.y - flap);
    ctx.stroke();
  }
}
function drawTerrain(time) {
  const ROWS = 52, COLS = 60;
  // Camera-space radial mesh: rows grow geometrically to the horizon.
  const rows = [];
  for (let j = 0; j <= ROWS; j++) rows.push(42 * Math.pow(1.115, j));
  const pts = [];
  for (let j = 0; j <= ROWS; j++) {
    const d = rows[j], half = d * 1.25 + 60, row = [];
    for (let i = 0; i <= COLS; i++) {
      const lat = -half + (2 * half * i) / COLS;
      const x = cam.x + cam.fx * d + cam.rx * lat;
      const z = cam.z + cam.fz * d + cam.rz * lat;
      const h = groundH(x, z);
      row.push({ x, z, h, s: project(x, Math.max(h, 0), z) });
    }
    pts.push(row);
  }
  for (let j = ROWS - 1; j >= 0; j--) {
    for (let i = 0; i < COLS; i++) {
      const a = pts[j][i], b = pts[j][i + 1], c = pts[j + 1][i + 1], d = pts[j + 1][i];
      if (!a.s || !b.s || !c.s || !d.s) continue;
      const hAvg = (a.h + b.h + c.h + d.h) / 4;
      const dist = rows[j];
      if (hAvg < -1.2) ctx.fillStyle = waterColor(hAvg, a.x, a.z, dist, time);
      else {
        const cell = Math.max(rows[j + 1] - rows[j], (2 * (rows[j] * 1.25 + 60)) / COLS);
        const slope = Math.max(Math.abs(b.h - a.h), Math.abs(d.h - a.h)) / cell;
        const shade = clamp(0.5 + ((a.h - b.h) * SUN_DIR.x + (a.h - d.h) * SUN_DIR.z) / (cell * 1.6), 0, 1);
        ctx.fillStyle = terrainColor(Math.max(hAvg, 0), slope, shade, dist, fbm(a.x / 340, a.z / 340));
      }
      ctx.beginPath();
      ctx.moveTo(a.s.x, a.s.y); ctx.lineTo(b.s.x, b.s.y);
      ctx.lineTo(c.s.x, c.s.y); ctx.lineTo(d.s.x, d.s.y);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1.3; ctx.stroke();
    }
  }
}
function drawTreesAndHouses() {
  const p = G.plane, items = [];
  for (const t of trees) {
    const dx = t.x - p.x, dz = t.z - p.z, d2 = dx * dx + dz * dz;
    if (d2 > 1900 * 1900) continue;
    items.push({ kind: 'tree', o: t, d2 });
  }
  for (const hse of houses) {
    const dx = hse.x - p.x, dz = hse.z - p.z, d2 = dx * dx + dz * dz;
    if (d2 > 2600 * 2600) continue;
    items.push({ kind: 'house', o: hse, d2 });
  }
  items.sort((a, b) => b.d2 - a.d2);
  for (const it of items.slice(0, 420)) {
    if (it.kind === 'tree') {
      const t = it.o, base = project(t.x, t.y, t.z);
      if (!base) continue;
      const hgt = 17 * t.s * base.s, wid = 6.5 * t.s * base.s;
      if (hgt < 2) continue;
      ctx.fillStyle = t.tone > 0.5 ? '#2f6b3e' : '#3c7d46';
      ctx.beginPath();
      ctx.moveTo(base.x - wid, base.y); ctx.lineTo(base.x, base.y - hgt); ctx.lineTo(base.x + wid, base.y);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,220,160,0.35)';
      ctx.beginPath();
      ctx.moveTo(base.x, base.y - hgt); ctx.lineTo(base.x + wid, base.y); ctx.lineTo(base.x, base.y);
      ctx.closePath(); ctx.fill();
    } else {
      drawHouse(it.o);
    }
  }
  drawLighthouse();
  for (const b of boats) {
    const s = project(b.x + Math.sin(b.rot) * 0, 0, b.z);
    if (!s || s.d > 2400) continue;
    const hull = 15 * s.s, mast = 21 * s.s;
    if (hull < 2) continue;
    ctx.fillStyle = '#7a4a34';
    ctx.beginPath();
    ctx.moveTo(s.x - hull, s.y); ctx.lineTo(s.x + hull, s.y);
    ctx.lineTo(s.x + hull * 0.7, s.y + hull * 0.32); ctx.lineTo(s.x - hull * 0.7, s.y + hull * 0.32);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fdf6e3';
    ctx.beginPath();
    ctx.moveTo(s.x, s.y - mast); ctx.lineTo(s.x, s.y - 2); ctx.lineTo(s.x + hull * 0.85, s.y - 2);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(s.x - hull * 1.4, s.y + hull * 0.4, hull * 2.8, Math.max(1, hull * 0.08));
  }
}
function drawHouse(hse) {
  const cos = Math.cos(hse.rot), sin = Math.sin(hse.rot);
  const corner = (lx, ly, lz) => project(
    hse.x + lx * cos - lz * sin, hse.y + ly, hse.z + lx * sin + lz * cos);
  const hw = hse.w / 2, hd = hse.d / 2, hh = hse.hgt;
  const c = [corner(-hw, 0, -hd), corner(hw, 0, -hd), corner(hw, 0, hd), corner(-hw, 0, hd)];
  const t = [corner(-hw, hh, -hd), corner(hw, hh, -hd), corner(hw, hh, hd), corner(-hw, hh, hd)];
  if (c.some(v => !v) || t.some(v => !v)) return;
  const face = (pts, fill) => {
    ctx.fillStyle = fill; ctx.beginPath();
    pts.forEach((pt, i) => i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y));
    ctx.closePath(); ctx.fill();
  };
  face([c[3], c[2], t[2], t[3]], hse.wall);
  face([c[1], c[2], t[2], t[1]], shadeHex(hse.wall, 0.78));
  face([c[0], c[1], t[1], t[0]], shadeHex(hse.wall, 0.6));
  const ridge1 = corner(0, hh + hse.d * 0.34, -hd), ridge2 = corner(0, hh + hse.d * 0.34, hd);
  if (ridge1 && ridge2) {
    face([t[3], t[2], ridge2, ridge1], hse.roof);
    face([t[1], t[0], ridge1, ridge2], shadeHex(hse.roof, 0.72));
  }
  // Lit windows facing the camera side.
  if (t[2].s > 0.14) {
    ctx.fillStyle = '#ffd98a';
    for (let i = 0; i < 3; i++) {
      const wx = lerp(t[3].x, t[2].x, 0.22 + i * 0.28), wy = lerp(t[3].y, t[2].y, 0.22 + i * 0.28);
      const s = Math.max(2, 3.4 * t[2].s);
      ctx.fillRect(wx - s / 2, wy + hh * t[2].s * 0.34, s, s * 1.25);
    }
  }
}
function shadeHex(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  return rgb([((n >> 16) & 255) * f, ((n >> 8) & 255) * f, (n & 255) * f]);
}
function drawLighthouse() {
  const baseY = Math.max(groundH(LIGHTHOUSE.x, LIGHTHOUSE.z), 1);
  const base = project(LIGHTHOUSE.x, baseY, LIGHTHOUSE.z);
  const top = project(LIGHTHOUSE.x, baseY + 58, LIGHTHOUSE.z);
  if (!base || !top || base.d > 3400) return;
  const wBot = 7.5 * base.s, wTop = 5 * top.s;
  for (let i = 0; i < 5; i++) {
    const y1 = lerp(base.y, top.y, i / 5), y2 = lerp(base.y, top.y, (i + 1) / 5);
    const w1 = lerp(wBot, wTop, i / 5), w2 = lerp(wBot, wTop, (i + 1) / 5);
    const cx1 = lerp(base.x, top.x, i / 5), cx2 = lerp(base.x, top.x, (i + 1) / 5);
    ctx.fillStyle = i % 2 ? '#f4ede0' : '#c94f3d';
    ctx.beginPath();
    ctx.moveTo(cx1 - w1, y1); ctx.lineTo(cx1 + w1, y1);
    ctx.lineTo(cx2 + w2, y2); ctx.lineTo(cx2 - w2, y2);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#33424f';
  ctx.fillRect(top.x - wTop * 1.25, top.y - 7 * top.s, wTop * 2.5, 7 * top.s);
  const lampGlow = ctx.createRadialGradient(top.x, top.y - 3 * top.s, 1, top.x, top.y - 3 * top.s, 42 * top.s + 8);
  lampGlow.addColorStop(0, 'rgba(255,240,190,0.95)'); lampGlow.addColorStop(1, 'rgba(255,240,190,0)');
  ctx.fillStyle = lampGlow;
  ctx.fillRect(top.x - 50 * top.s - 8, top.y - 50 * top.s - 8, 100 * top.s + 16, 100 * top.s + 16);
}
function drawClouds(time) {
  const sorted = clouds.map(c => ({ c, s: project(c.x, c.y, c.z) }))
    .filter(o => o.s && o.s.d < 5200).sort((a, b) => b.s.d - a.s.d);
  for (const { c, s } of sorted) {
    const w = c.s * s.s;
    if (w < 14) continue;
    const alpha = clamp(1.15 - s.d / 5200, 0.25, 0.92) * clamp((s.d - 300) / 800, 0, 1);
    for (let i = 0; i < 6; i++) {
      const ox = (hash2(c.seed, i) - 0.5) * w * 1.5;
      const oy = (hash2(c.seed, i + 9) - 0.5) * w * 0.34;
      const r = w * (0.32 + hash2(c.seed, i + 17) * 0.3);
      const g = ctx.createRadialGradient(s.x + ox, s.y + oy - r * 0.3, r * 0.1, s.x + ox, s.y + oy, r);
      g.addColorStop(0, 'rgba(255,248,238,' + alpha + ')');
      g.addColorStop(0.7, 'rgba(250,226,205,' + alpha * 0.75 + ')');
      g.addColorStop(1, 'rgba(250,226,205,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(s.x + ox, s.y + oy, r * 1.5, r * 0.62, 0, 0, TAU); ctx.fill();
    }
  }
}
function drawRing(r, isNext, time) {
  const SEG = 40, pts = [];
  // Ring plane: horizontal axis perpendicular to course normal, vertical axis up.
  const hx = r.nz, hz = -r.nx;
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * TAU;
    const x = r.x + Math.cos(a) * hx * RING_R;
    const z = r.z + Math.cos(a) * hz * RING_R;
    const y = r.y + Math.sin(a) * RING_R;
    pts.push(project(x, y, z));
  }
  if (pts.some(p => !p)) return;
  const centre = project(r.x, r.y, r.z);
  const pulse = isNext ? 1 + Math.sin(time * 4.5) * 0.16 : 1;
  const lw = clamp(2.6 * centre.s * pulse, 2, 15);
  ctx.lineCap = 'round';
  const stroke = (style, width) => {
    ctx.strokeStyle = style; ctx.lineWidth = width; ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.stroke();
  };
  if (isNext) {
    // Beacon pillar so the next ring reads from far away.
    const foot = project(r.x, Math.max(groundH(r.x, r.z), 0), r.z);
    if (foot) {
      const bg = ctx.createLinearGradient(0, centre.y, 0, foot.y);
      bg.addColorStop(0, 'rgba(255,205,80,0.5)'); bg.addColorStop(1, 'rgba(255,205,80,0)');
      ctx.fillStyle = bg;
      const bw = clamp(9 * centre.s, 3, 42);
      ctx.fillRect(centre.x - bw / 2, centre.y, bw, foot.y - centre.y);
    }
    stroke('rgba(255,190,60,0.4)', lw * 2.6);
    stroke('#ffc93c', lw);
    stroke('#fff3c4', lw * 0.42);
    // Orbiting sparkles.
    ctx.fillStyle = '#ffe9a8';
    for (let i = 0; i < 10; i++) {
      const a = time * 1.7 + i * TAU / 10;
      const p = project(r.x + Math.cos(a) * hx * (RING_R + 5),
                        r.y + Math.sin(a) * (RING_R + 5),
                        r.z + Math.cos(a) * hz * (RING_R + 5));
      if (p) { ctx.beginPath(); ctx.arc(p.x, p.y, clamp(1.6 * p.s, 1.4, 5), 0, TAU); ctx.fill(); }
    }
  } else {
    stroke(r.passed ? 'rgba(127,227,195,0.55)' : 'rgba(110,205,220,0.6)', lw * 0.8);
  }
}
function drawBay(time) {
  // Buoyed splashdown lane: two rows of bobbing orange buoys + a centre line.
  const corners = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 8; i++) {
      const z = BAY.z - BAY.len / 2 + (BAY.len * i) / 8;
      const x = BAY.x + side * BAY.w;
      const bob = Math.sin(time * 2 + i * 1.3 + side) * 0.7;
      const s = project(x, 1.6 + bob, z);
      if (!s) continue;
      corners.push(s);
      const r = clamp(3.4 * s.s, 2, 17);
      ctx.fillStyle = '#ff7a3c';
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff1e0';
      ctx.fillRect(s.x - r, s.y - r * 0.28, r * 2, r * 0.5);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.ellipse(s.x, s.y + r * 1.15, r * 1.7, r * 0.4, 0, 0, TAU); ctx.fill();
    }
  }
  if (G.ringIdx >= rings.length) {
    const a = project(BAY.x, 2, BAY.z - BAY.len / 2), b = project(BAY.x, 2, BAY.z + BAY.len / 2);
    if (a && b) {
      ctx.strokeStyle = 'rgba(255,220,130,' + (0.55 + Math.sin(time * 5) * 0.3) + ')';
      ctx.lineWidth = 4; ctx.setLineDash([16, 12]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

function drawPlane(time) {
  const p = G.plane;
  const c = project(p.x, p.y, p.z);
  if (!c) return;
  // Soft shadow on water / land below.
  const sh = project(p.x, Math.max(groundH(p.x, p.z), 0) + 0.6, p.z);
  if (sh && p.y < 320) {
    ctx.fillStyle = 'rgba(10,40,55,' + clamp(0.34 - p.y / 1100, 0.05, 0.3) + ')';
    ctx.beginPath();
    ctx.ellipse(sh.x, sh.y, 46 * sh.s * 2.2, 12 * sh.s * 2.2, 0, 0, TAU); ctx.fill();
  }
  // Contrail puffs behind the wingtips.
  for (const tr of G.trail) {
    const s = project(tr.x, tr.y, tr.z);
    if (!s) continue;
    ctx.fillStyle = 'rgba(255,255,255,' + (tr.life * 0.16) + ')';
    ctx.beginPath(); ctx.arc(s.x, s.y, clamp((1.5 - tr.life) * 9 * s.s, 1, 22), 0, TAU); ctx.fill();
  }
  ctx.save();
  ctx.translate(c.x, c.y - 14);
  ctx.rotate(-p.bank * 0.92);
  const u = 1.42; // plane scale on screen
  // Tailplane + fin (nearest the camera).
  ctx.fillStyle = '#c94f3d';
  ctx.beginPath();
  ctx.moveTo(-58 * u, 16 * u); ctx.lineTo(58 * u, 16 * u);
  ctx.lineTo(44 * u, 26 * u); ctx.lineTo(-44 * u, 26 * u); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e8eef2';
  ctx.fillRect(-58 * u, 15 * u, 116 * u, 3.4 * u);
  ctx.fillStyle = '#d95f47';
  ctx.beginPath();
  ctx.moveTo(-7 * u, 20 * u); ctx.lineTo(0, -34 * u); ctx.lineTo(9 * u, 20 * u); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f6c453';
  ctx.beginPath(); ctx.arc(1 * u, -8 * u, 5.2 * u, 0, TAU); ctx.fill(); // tail roundel
  // Main wing (high wing on struts, classic bush-plane).
  const wingGrad = ctx.createLinearGradient(0, -46 * u, 0, -18 * u);
  wingGrad.addColorStop(0, '#f3f6f8'); wingGrad.addColorStop(1, '#cfdde6');
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-118 * u, -30 * u); ctx.lineTo(118 * u, -30 * u);
  ctx.lineTo(104 * u, -14 * u); ctx.lineTo(-104 * u, -14 * u); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c94f3d';
  ctx.fillRect(-118 * u, -31.5 * u, 236 * u, 4.6 * u);
  ctx.fillStyle = 'rgba(70,100,120,0.55)';
  for (let i = -5; i <= 5; i++) if (i) ctx.fillRect(i * 19 * u, -29 * u, 1.6 * u, 14 * u);
  // Struts.
  ctx.strokeStyle = '#5a6b76'; ctx.lineWidth = 3 * u;
  ctx.beginPath();
  ctx.moveTo(-16 * u, 8 * u); ctx.lineTo(-64 * u, -15 * u);
  ctx.moveTo(16 * u, 8 * u); ctx.lineTo(64 * u, -15 * u);
  ctx.moveTo(-10 * u, -14 * u); ctx.lineTo(-64 * u, -15 * u);
  ctx.moveTo(10 * u, -14 * u); ctx.lineTo(64 * u, -15 * u);
  ctx.stroke();
  // Fuselage.
  const fus = ctx.createLinearGradient(-24 * u, 0, 24 * u, 0);
  fus.addColorStop(0, '#d7e3ea'); fus.addColorStop(0.5, '#f7fafc'); fus.addColorStop(1, '#b9ccd8');
  ctx.fillStyle = fus;
  ctx.beginPath();
  ctx.moveTo(0, -34 * u);
  ctx.bezierCurveTo(23 * u, -30 * u, 25 * u, -2 * u, 15 * u, 20 * u);
  ctx.lineTo(-15 * u, 20 * u);
  ctx.bezierCurveTo(-25 * u, -2 * u, -23 * u, -30 * u, 0, -34 * u);
  ctx.fill();
  ctx.fillStyle = '#2e7fa8'; // cheatline
  ctx.fillRect(-19 * u, 4 * u, 38 * u, 6.5 * u);
  // Cabin glass with pilot silhouette + lit interior.
  const glass = ctx.createLinearGradient(0, -34 * u, 0, -6 * u);
  glass.addColorStop(0, '#bfe6f2'); glass.addColorStop(1, '#4d84a3');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.moveTo(-15 * u, -12 * u); ctx.quadraticCurveTo(-16 * u, -33 * u, 0, -34 * u);
  ctx.quadraticCurveTo(16 * u, -33 * u, 15 * u, -12 * u);
  ctx.quadraticCurveTo(0, -6 * u, -15 * u, -12 * u); ctx.fill();
  ctx.fillStyle = 'rgba(255,214,140,0.85)'; // instrument glow
  ctx.fillRect(-12 * u, -13.5 * u, 24 * u, 3.4 * u);
  ctx.fillStyle = '#3a2e28'; // pilot head + cap
  ctx.beginPath(); ctx.arc(0, -21 * u, 6.4 * u, 0, TAU); ctx.fill();
  ctx.fillStyle = '#c94f3d';
  ctx.beginPath(); ctx.arc(0, -23.5 * u, 6.8 * u, Math.PI, TAU); ctx.fill();
  ctx.fillRect(-7 * u, -24.5 * u, 14 * u, 2.4 * u);
  // Pontoons.
  for (const side of [-1, 1]) {
    const px = side * 30 * u;
    ctx.strokeStyle = '#5a6b76'; ctx.lineWidth = 3.2 * u;
    ctx.beginPath();
    ctx.moveTo(side * 10 * u, 14 * u); ctx.lineTo(px, 34 * u);
    ctx.moveTo(side * 12 * u, 2 * u); ctx.lineTo(px, 30 * u);
    ctx.stroke();
    const pg = ctx.createLinearGradient(px - 8 * u, 0, px + 8 * u, 0);
    pg.addColorStop(0, '#c9d8e2'); pg.addColorStop(0.5, '#f2f7fa'); pg.addColorStop(1, '#a9bfce');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.ellipse(px, 40 * u, 8.5 * u, 15 * u, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#c94f3d';
    ctx.beginPath(); ctx.ellipse(px, 30.5 * u, 8 * u, 5 * u, 0, Math.PI, TAU); ctx.fill();
  }
  // Propeller blur disc ahead of the nose.
  ctx.fillStyle = 'rgba(230,240,246,0.16)';
  ctx.beginPath(); ctx.ellipse(0, -30 * u, 40 * u, 40 * u, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(90,110,125,0.5)'; ctx.lineWidth = 2.4 * u;
  for (let i = 0; i < 3; i++) {
    const a = p.prop + i * TAU / 3;
    ctx.beginPath();
    ctx.moveTo(0, -30 * u);
    ctx.lineTo(Math.cos(a) * 38 * u, -30 * u + Math.sin(a) * 38 * u);
    ctx.stroke();
  }
  // Blinking nav lights.
  const blink = (time % 1.2) < 0.14;
  ctx.fillStyle = blink ? '#ff5a4e' : '#8c3a34';
  ctx.beginPath(); ctx.arc(-117 * u, -28 * u, 4 * u, 0, TAU); ctx.fill();
  ctx.fillStyle = blink ? '#5aff8a' : '#2e7a4a';
  ctx.beginPath(); ctx.arc(117 * u, -28 * u, 4 * u, 0, TAU); ctx.fill();
  ctx.restore();
}
function drawParticles() {
  for (const pt of G.particles) {
    const s = project(pt.x, pt.y, pt.z);
    if (!s) continue;
    ctx.globalAlpha = clamp(pt.life, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(s.x, s.y, clamp(pt.size * s.s, 1.2, 9), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---- HUD ----
function panel(x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r || 12);
  ctx.fillStyle = 'rgba(10,32,46,0.62)'; ctx.fill();
  ctx.strokeStyle = 'rgba(160,215,235,0.4)'; ctx.lineWidth = 1.4; ctx.stroke();
}
function dial(cx, cy, r, value, min, max, label, unit, color) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
  ctx.fillStyle = 'rgba(8,26,38,0.88)'; ctx.fill();
  ctx.strokeStyle = 'rgba(170,220,240,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    const big = i % 5 === 0;
    ctx.strokeStyle = 'rgba(220,240,250,0.85)'; ctx.lineWidth = big ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
    ctx.lineTo(cx + Math.cos(a) * r * (big ? 0.64 : 0.72), cy + Math.sin(a) * r * (big ? 0.64 : 0.72));
    ctx.stroke();
  }
  const t = clamp((value - min) / (max - min), 0, 1);
  const a = Math.PI * 0.75 + t * Math.PI * 1.5;
  ctx.strokeStyle = color; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * r * 0.74, cy + Math.sin(a) * r * 0.74); ctx.stroke();
  ctx.fillStyle = '#eaf6fb'; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, TAU); ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#bfe3f2'; ctx.font = '600 10px system-ui, sans-serif';
  ctx.fillText(label, cx, cy + r * 0.52);
  ctx.fillStyle = '#ffffff'; ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText(Math.round(value) + unit, cx, cy + r * 0.52 + 16);
}
function drawHUD(time) {
  const p = G.plane;
  // Top bar: mission + score + timer.
  panel(18, 16, 442, 58);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd76a'; ctx.font = '800 19px system-ui, sans-serif';
  ctx.fillText('TIDEWING COURIER', 36, 42);
  ctx.fillStyle = '#d9eef7'; ctx.font = '600 14.5px system-ui, sans-serif';
  const obj = G.ringIdx < rings.length
    ? 'Ring ' + (G.ringIdx + 1) + ' of 8 — follow the gold beacon'
    : 'All rings flown — splash down in the buoyed bay';
  ctx.fillText(obj, 36, 64);
  panel(W - 330, 16, 312, 58);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff'; ctx.font = '800 24px system-ui, sans-serif';
  ctx.fillText(G.score.toLocaleString('en-US'), W - 152, 45);
  ctx.fillStyle = '#bfe3f2'; ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText('SCORE', W - 152, 64);
  const mm = String(Math.floor(G.t / 60)).padStart(2, '0');
  const ss = String(Math.floor(G.t % 60)).padStart(2, '0');
  ctx.fillStyle = '#ffffff'; ctx.font = '800 24px system-ui, sans-serif';
  ctx.fillText(mm + ':' + ss, W - 36, 45);
  ctx.fillStyle = '#bfe3f2'; ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText('TIME', W - 36, 64);
  // Ring pips.
  for (let i = 0; i < rings.length; i++) {
    ctx.beginPath(); ctx.arc(W / 2 - 84 + i * 24, 40, 8, 0, TAU);
    ctx.fillStyle = rings[i].passed ? '#7fe3c3' : (i === G.ringIdx ? '#ffc93c' : 'rgba(200,230,242,0.35)');
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,40,55,0.6)'; ctx.lineWidth = 1.6; ctx.stroke();
  }
  // Compass tape.
  panel(W / 2 - 190, 56, 380, 34, 9);
  const headingDeg = ((p.heading * 180 / Math.PI) % 360 + 360) % 360;
  ctx.textAlign = 'center'; ctx.font = '700 14px system-ui, sans-serif';
  for (let d = -60; d <= 60; d += 15) {
    const deg = ((Math.round(headingDeg / 15) * 15 + d) % 360 + 360) % 360;
    const x = W / 2 + (deg - headingDeg > 180 ? deg - headingDeg - 360 : deg - headingDeg < -180 ? deg - headingDeg + 360 : deg - headingDeg) * 3.1;
    if (x < W / 2 - 182 || x > W / 2 + 182) continue;
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    ctx.fillStyle = names[deg] ? '#ffd76a' : 'rgba(215,238,247,0.8)';
    ctx.fillText(names[deg] || String(deg), x, 79);
  }
  ctx.fillStyle = '#ff7a3c';
  ctx.beginPath(); ctx.moveTo(W / 2 - 7, 58); ctx.lineTo(W / 2 + 7, 58); ctx.lineTo(W / 2, 68); ctx.closePath(); ctx.fill();
  // Objective arrow + distance.
  const tgt = targetPoint();
  const dist = Math.hypot(tgt.x - p.x, tgt.z - p.z);
  const rel = angWrap(Math.atan2(tgt.x - p.x, tgt.z - p.z) - p.heading);
  panel(W / 2 - 92, 98, 184, 36, 9);
  ctx.save();
  ctx.translate(W / 2 - 58, 116); ctx.rotate(rel);
  ctx.fillStyle = '#ffc93c';
  ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8, 8); ctx.lineTo(0, 3); ctx.lineTo(-8, 8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffffff'; ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText((dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'), W / 2 - 38, 122);
  // Instrument cluster, bottom centre.
  panel(W / 2 - 252, H - 138, 504, 122, 16);
  dial(W / 2 - 168, H - 78, 47, p.speed * 1.944, 0, 180, 'KNOTS', '', '#ffd76a');
  // Artificial horizon.
  const hx = W / 2, hy = H - 78, hr = 47;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU); ctx.clip();
  ctx.translate(hx, hy); ctx.rotate(-p.bank); ctx.translate(0, p.pitch * 90);
  ctx.fillStyle = '#5ea8cf'; ctx.fillRect(-hr * 1.6, -hr * 1.8, hr * 3.2, hr * 1.8);
  ctx.fillStyle = '#8a6a4a'; ctx.fillRect(-hr * 1.6, 0, hr * 3.2, hr * 1.8);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-hr * 1.6, -1.2, hr * 3.2, 2.4);
  ctx.restore();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, TAU);
  ctx.strokeStyle = 'rgba(170,220,240,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hx - 26, hy); ctx.lineTo(hx - 8, hy); ctx.lineTo(hx, hy + 6);
  ctx.lineTo(hx + 8, hy); ctx.lineTo(hx + 26, hy); ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillStyle = '#bfe3f2'; ctx.font = '600 10px system-ui, sans-serif';
  ctx.fillText('ATTITUDE', hx, hy + hr * 0.62);
  dial(W / 2 + 168, H - 78, 47, Math.max(p.y, 0) * 3.281, 0, 2500, 'FEET', '', '#7fe3c3');
  // Throttle bar.
  ctx.fillStyle = 'rgba(190,225,240,0.35)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 236, H - 128, 16, 100, 6); ctx.fill();
  ctx.fillStyle = '#ff9a3c';
  const th = p.throttle * 100;
  ctx.beginPath(); ctx.roundRect(W / 2 - 236, H - 128 + (100 - th), 16, th, 6); ctx.fill();
  ctx.fillStyle = '#bfe3f2'; ctx.font = '600 10px system-ui, sans-serif'; ctx.textAlign = 'center';
  if (p.speed < 27 && G.mode === 'flying') {
    ctx.fillStyle = (time % 0.7) < 0.42 ? '#ff6a55' : 'rgba(255,106,85,0.35)';
    ctx.font = '800 21px system-ui, sans-serif';
    ctx.fillText('STALL — nose down, add throttle', W / 2, 168);
  }
  // Minimap.
  const mx = W - 196, my = H - 196, ms = 178;
  panel(mx - 8, my - 8, ms + 16, ms + 16, 14);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(mx, my, ms, ms, 10); ctx.clip();
  ctx.fillStyle = '#1d6d8c'; ctx.fillRect(mx, my, ms, ms);
  const toMap = (x, z) => [mx + (x / WORLD + 0.5) * ms, my + (0.5 - z / WORLD) * ms];
  ctx.fillStyle = '#69a860';
  for (const [ix, iz, ir] of ISLANDS) {
    const [cx2, cy2] = toMap(ix, iz);
    ctx.beginPath(); ctx.ellipse(cx2, cy2, ir / WORLD * ms, ir / WORLD * ms, 0, 0, TAU); ctx.fill();
  }
  const [vx, vy2] = toMap(VOLCANO.x, VOLCANO.z);
  ctx.fillStyle = '#8a7a68';
  ctx.beginPath(); ctx.arc(vx, vy2, VOLCANO.r / WORLD * ms * 0.8, 0, TAU); ctx.fill();
  rings.forEach((r, i) => {
    const [rx2, ry2] = toMap(r.x, r.z);
    ctx.beginPath(); ctx.arc(rx2, ry2, i === G.ringIdx ? 6 : 4, 0, TAU);
    ctx.fillStyle = r.passed ? '#7fe3c3' : (i === G.ringIdx ? '#ffc93c' : 'rgba(220,240,250,0.75)');
    ctx.fill();
  });
  const [bx, by] = toMap(BAY.x, BAY.z);
  ctx.strokeStyle = '#ff9a3c'; ctx.lineWidth = 2.4;
  ctx.strokeRect(bx - 7, by - 12, 14, 24);
  const [px2, py2] = toMap(p.x, p.z);
  ctx.save(); ctx.translate(px2, py2); ctx.rotate(p.heading);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 2.5); ctx.lineTo(-5.5, 6);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  ctx.textAlign = 'left'; ctx.fillStyle = '#bfe3f2'; ctx.font = '600 10.5px system-ui, sans-serif';
  ctx.fillText('ARCHIPELAGO CHART', mx + 2, my - 14 + 8);
  // Controls hint + message toast.
  ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(230,245,250,0.92)';
  ctx.font = '600 13.5px system-ui, sans-serif';
  ctx.fillText('W/S pitch · A/D bank · Shift/Ctrl throttle · Space boost · drag to steer', 20, H - 20);
  if (G.messageT > 0 && G.message) {
    ctx.globalAlpha = clamp(G.messageT, 0, 1);
    panel(W / 2 - 330, 142, 660, 40, 11);
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff6da';
    ctx.font = '700 17.5px system-ui, sans-serif';
    ctx.fillText(G.message, W / 2, 168);
    ctx.globalAlpha = 1;
  }
}
function drawOverlay() {
  if (G.mode === 'title') {
    ctx.fillStyle = 'rgba(8,28,42,0.38)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,205,110,0.95)'; ctx.font = '700 21px system-ui, sans-serif';
    ctx.fillText('✉  THE EVENING MAIL RUN  ✉', W / 2, 168);
    ctx.fillStyle = '#ffffff'; ctx.font = '900 84px system-ui, sans-serif';
    ctx.shadowColor = 'rgba(0,30,50,0.55)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
    ctx.fillText('TIDEWING COURIER', W / 2, 248);
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.fillStyle = '#eaf6fb'; ctx.font = '600 21px system-ui, sans-serif';
    ctx.fillText('Thread 8 golden rings over the archipelago, then splash down in the bay.', W / 2, 296);
    ctx.font = '600 17px system-ui, sans-serif'; ctx.fillStyle = '#cfe9f4';
    ctx.fillText('Centre of the ring scores more. Gentle water landings only — land is not your friend.', W / 2, 330);
    panel(W / 2 - 300, 366, 600, 118, 16);
    ctx.fillStyle = '#ffffff'; ctx.font = '700 18px system-ui, sans-serif';
    ctx.fillText('W / S  pitch      A / D  bank      Shift / Ctrl  throttle', W / 2, 404);
    ctx.fillText('Space  boost      drag mouse to steer      P pause · R restart · M mute', W / 2, 436);
    ctx.fillStyle = '#ffd76a'; ctx.font = '800 24px system-ui, sans-serif';
    ctx.fillText('Press ENTER or click to take off', W / 2, 540);
    if (G.best > 0) {
      ctx.fillStyle = '#bfe3f2'; ctx.font = '700 16px system-ui, sans-serif';
      ctx.fillText('Best score: ' + G.best.toLocaleString('en-US'), W / 2, 578);
    }
  } else if (G.mode === 'done' || G.mode === 'crashed' || G.mode === 'paused') {
    ctx.fillStyle = 'rgba(8,28,42,0.45)'; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = G.mode === 'crashed' ? '#ffb27a' : '#ffffff';
    ctx.font = '900 58px system-ui, sans-serif';
    ctx.fillText(G.mode === 'paused' ? 'PAUSED' : G.mode === 'done' ? 'MAIL DELIVERED!' : 'SPLASHED OUT', W / 2, 272);
    ctx.fillStyle = '#eaf6fb'; ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText(G.message, W / 2, 322);
    ctx.font = '800 30px system-ui, sans-serif'; ctx.fillStyle = '#ffd76a';
    ctx.fillText('Score ' + G.score.toLocaleString('en-US') +
      (G.best ? '   ·   Best ' + G.best.toLocaleString('en-US') : ''), W / 2, 376);
    ctx.fillStyle = '#ffffff'; ctx.font = '700 19px system-ui, sans-serif';
    ctx.fillText(G.mode === 'paused' ? 'Press P to resume' : 'Press R or click to fly again', W / 2, 428);
  }
}
function render(time) {
  setupCamera();
  drawSky(time);
  drawTerrain(time);
  drawBay(time);
  rings.forEach((r, i) => { if (Math.hypot(r.x - G.plane.x, r.z - G.plane.z) < 4200) drawRing(r, i === G.ringIdx, time); });
  drawTreesAndHouses();
  drawClouds(time);
  drawParticles();
  drawPlane(time);
  if (G.mode !== 'title') drawHUD(time);
  drawOverlay();
}
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (G.mode !== 'paused') update(dt);
  render(now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
