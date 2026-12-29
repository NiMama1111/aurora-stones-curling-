// Aurora Stones — an original top-down curling game.
// Drag back and release to throw. While your stone slides, sweep with fast
// mouse strokes (or hold Space) to carry it further. Red vs Yellow, eight
// stones each per end, four ends, hammer to the team that did not score.
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const W = 1600, H = 900;
const SHEET = { x: 80, y: 148, w: 1440, h: 612 };
const HOUSE = { x: 1275, y: 454, r: 172 };
const HACK = { x: 225, y: 454 };
const STONE_R = 21;
const FRICTION = 58;          // px/s^2 on unswept ice
const SWEPT_FRICTION = 30;    // while sweeping hard
const RESTITUTION = 0.92;
const STONES_PER_END = 8;
const TOTAL_ENDS = 4;
const TEAM = [
  { name: 'Red', main: '#e23b3b', dark: '#8f1d1d', light: '#ff8a7a' },
  { name: 'Yellow', main: '#f2b705', dark: '#9a7200', light: '#ffe27a' },
];

let view = { scale: 1, ox: 0, oy: 0 };
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  view.scale = Math.min(canvas.width / W, canvas.height / H);
  view.ox = (canvas.width - W * view.scale) / 2;
  view.oy = (canvas.height - H * view.scale) / 2;
}
addEventListener('resize', resize);
resize();

// Deterministic pebble texture for the ice.
function mulberry(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pebbles = [];
{
  const rnd = mulberry(20261229);
  for (let i = 0; i < 2600; i++) {
    pebbles.push({ x: SHEET.x + rnd() * SHEET.w, y: SHEET.y + rnd() * SHEET.h, r: 0.8 + rnd() * 1.9, a: 0.05 + rnd() * 0.16 });
  }
}

// ---- sound: tiny generated clicks and ice hiss, no audio files ----
let audio = null, muted = false;
function ensureAudio() {
  if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; } }
  if (audio && audio.state === 'suspended') audio.resume();
}
function blip(freq, dur, gain, type = 'sine') {
  if (!audio || muted) return;
  const t = audio.currentTime;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
}
function clack(strength) {
  if (!audio || muted) return;
  const t = audio.currentTime;
  const len = Math.floor(audio.sampleRate * 0.07);
  const buf = audio.createBuffer(1, len, audio.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audio.createBufferSource(); src.buffer = buf;
  const f = audio.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 2.5;
  const g = audio.createGain(); g.gain.value = Math.min(0.5, strength);
  src.connect(f).connect(g).connect(audio.destination); src.start(t);
  blip(320, 0.09, Math.min(0.18, strength * 0.4), 'triangle');
}

// ---- game state ----
const G = {
  screen: 'title',        // title | play | endSummary | matchOver
  mode: 'ai',             // ai | two
  paused: false,
  end: 1,
  hammer: 1,              // Yellow starts with hammer, Red throws first
  score: [0, 0],
  endScores: [],
  stones: [],             // {x,y,vx,vy,team,spin,angle,live}
  thrown: [0, 0],
  turn: 0,
  phase: 'aim',           // aim | moving | aiAim | settle
  aimAngle: 0, aimPower: 0.52, spin: 1,
  drag: null,
  sweep: 0,               // 0..1 current sweeping effort
  brushTrail: [],         // {x,y,life,width,charge} aurora-charged ice, lasts the end
  auroraCharge: 0,        // 0..1 charge under the moving stone
  auroraSeen: false,
  particles: [],
  message: '',
  messageT: 0,
  aiTimer: 0, aiPlan: null,
  settleTimer: 0,
  lastScored: null,
  shotMode: false,
  time: 0,
};

function announce(text) { statusEl.textContent = text; }
function say(text, seconds = 3.2) { G.message = text; G.messageT = seconds; announce(text); }

function resetMatch() {
  G.end = 1; G.hammer = 1; G.score = [0, 0]; G.endScores = [];
  G.screen = 'play';
  startEnd();
}
function startEnd() {
  G.stones = []; G.thrown = [0, 0]; G.brushTrail = []; G.particles = []; G.auroraCharge = 0; G.auroraSeen = false;
  G.turn = 1 - G.hammer;
  G.phase = 'aim'; G.aimAngle = 0; G.aimPower = 0.52; G.spin = 1; G.drag = null;
  say(`End ${G.end} of ${TOTAL_ENDS} — ${TEAM[G.turn].name} to throw. ${TEAM[G.hammer].name} has the hammer.`);
  maybeAiTurn();
}
function stonesLeft(team) { return STONES_PER_END - G.thrown[team]; }
function currentStonePos() { return { x: HACK.x, y: HACK.y }; }

function throwStone(team, angle, power, spin) {
  const speed = 240 + power * 430;
  const s = {
    x: HACK.x, y: HACK.y,
    vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    team, spin, angle: Math.random() * Math.PI * 2, live: true, moving: true,
  };
  G.stones.push(s);
  G.thrown[team]++;
  G.phase = 'moving';
  G.sweep = 0;
  blip(180, 0.16, 0.12, 'triangle');
  return s;
}

function maybeAiTurn() {
  if (G.screen !== 'play' || G.mode !== 'ai' || G.turn !== 1) return;
  if (stonesLeft(1) <= 0) return;
  G.phase = 'aiAim';
  G.aiTimer = 1.15;
  G.aiPlan = planAiShot();
}
function planAiShot() {
  // Draw to the button, or take out Red's best stone when it sits shot.
  const reds = G.stones.filter(s => s.team === 0 && dist(s, HOUSE) < HOUSE.r + STONE_R)
    .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE));
  const yellows = G.stones.filter(s => s.team === 1 && dist(s, HOUSE) < HOUSE.r + STONE_R)
    .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE));
  let tx = HOUSE.x + (Math.random() * 70 - 35), ty = HOUSE.y + (Math.random() * 90 - 45), takeout = false;
  if (reds.length && (!yellows.length || dist(reds[0], HOUSE) < dist(yellows[0], HOUSE))) {
    tx = reds[0].x; ty = reds[0].y; takeout = true;
  }
  const dx = tx - HACK.x, dy = ty - HACK.y;
  const d = Math.hypot(dx, dy);
  const spin = dy > 10 ? -1 : 1;
  // Aim off-line to allow for curl, pick speed from friction maths + margin.
  const angle = Math.atan2(dy, dx) + spin * 0.028 + (Math.random() - 0.5) * 0.012;
  const want = Math.sqrt(2 * FRICTION * d) * (takeout ? 1.22 : 1.015) * (0.985 + Math.random() * 0.03);
  const power = Math.max(0.08, Math.min(1, (want - 240) / 430));
  return { angle, power, spin };
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function stepPhysics(dt) {
  let anyMoving = false;
  for (const s of G.stones) {
    if (!s.live) continue;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed > 0.01) {
      anyMoving = true;
      const sweeping = G.phase === 'moving' && s === G.stones[G.stones.length - 1];
      // Aurora charge: ice swept earlier stays charged for the whole end.
      // A stone riding a charged trail glides further and curls less.
      let charge = 0;
      for (const t of G.brushTrail) {
        const dd = Math.hypot(s.x - t.x, s.y - t.y);
        if (dd < t.width) charge = Math.max(charge, (t.charge || 0.5) * (1 - dd / t.width) * Math.min(1, t.life));
      }
      if (sweeping) {
        G.auroraCharge = charge;
        if (charge > 0.35 && !G.auroraSeen) { G.auroraSeen = true; say('Aurora charge! Charged ice carries the stone further and straightens its curl.', 3.4); }
      }
      const baseFriction = sweeping ? FRICTION - (FRICTION - SWEPT_FRICTION) * G.sweep : FRICTION;
      const friction = baseFriction * (1 - 0.45 * charge);
      // Curl: lateral acceleration, stronger as the stone slows.
      const curl = s.spin * 26 * Math.min(1, 190 / Math.max(speed, 60)) * (1 - 0.55 * charge);
      const px = -s.vy / speed, py = s.vx / speed;
      s.vx += px * curl * dt;
      s.vy += py * curl * dt;
      const ns = Math.max(0, speed - friction * dt);
      if (ns === 0) { s.vx = 0; s.vy = 0; }
      else { const k = ns / Math.hypot(s.vx, s.vy); s.vx *= k; s.vy *= k; }
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.angle += s.spin * dt * 1.4;
      // Brush trail + ice spray ahead of a swept stone.
      if (sweeping && G.sweep > 0.12 && speed > 40) {
        const fx = s.x + (s.vx / speed) * (STONE_R + 16);
        const fy = s.y + (s.vy / speed) * (STONE_R + 16);
        G.brushTrail.push({ x: fx, y: fy, life: 1, width: 30 + G.sweep * 34, angle: Math.atan2(s.vy, s.vx), charge: 0.35 + G.sweep * 0.65 });
        if (Math.random() < 0.75) {
          G.particles.push({
            x: fx + (Math.random() - 0.5) * 44, y: fy + (Math.random() - 0.5) * 44,
            vx: (Math.random() - 0.5) * 70, vy: (Math.random() - 0.5) * 70,
            life: 0.5 + Math.random() * 0.4, r: 1.5 + Math.random() * 2.6,
          });
        }
      }
    }
    // Out of the sheet: stone is removed.
    if (s.x > SHEET.x + SHEET.w + 6 || s.y < SHEET.y - 4 || s.y > SHEET.y + SHEET.h + 4) {
      if (s.live && (s.vx || s.vy)) say(`${TEAM[s.team].name} stone slides out of play.`, 2.2);
      s.live = false; s.vx = 0; s.vy = 0;
    }
  }
  // Stone-on-stone collisions, equal mass elastic with restitution.
  for (let i = 0; i < G.stones.length; i++) {
    for (let j = i + 1; j < G.stones.length; j++) {
      const a = G.stones[i], b = G.stones[j];
      if (!a.live || !b.live) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy), min = STONE_R * 2;
      if (d > 0.001 && d < min) {
        const nx = dx / d, ny = dy / d, overlap = (min - d) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const impulse = -(1 + RESTITUTION) * vn / 2;
          a.vx -= impulse * nx; a.vy -= impulse * ny;
          b.vx += impulse * nx; b.vy += impulse * ny;
          clack(Math.min(0.55, Math.abs(vn) / 420));
          for (let k = 0; k < 8; k++) {
            G.particles.push({
              x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
              vx: (Math.random() - 0.5) * 150, vy: (Math.random() - 0.5) * 150,
              life: 0.35 + Math.random() * 0.3, r: 1.4 + Math.random() * 2.2,
            });
          }
        }
      }
    }
  }
  return anyMoving;
}

function scoreEnd() {
  const inHouse = G.stones.filter(s => s.live && dist(s, HOUSE) <= HOUSE.r)
    .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE));
  if (!inHouse.length) return { team: -1, points: 0 };
  const winner = inHouse[0].team;
  const oppBest = inHouse.find(s => s.team !== winner);
  const limit = oppBest ? dist(oppBest, HOUSE) : Infinity;
  const points = inHouse.filter(s => s.team === winner && dist(s, HOUSE) < limit).length;
  return { team: winner, points };
}

function afterThrow() {
  // Hog-line rule, simplified: a thrown stone that stops short of the far
  // hog line without touching another stone is removed.
  const last = G.stones[G.stones.length - 1];
  if (last && last.live && last.x < HOUSE.x - HOUSE.r - 130) {
    const touched = G.stones.some(s => s !== last && s.live && dist(s, last) < STONE_R * 2 + 3);
    if (!touched) { last.live = false; say('Short of the hog line — stone removed.', 2.4); }
  }
  if (stonesLeft(0) === 0 && stonesLeft(1) === 0) {
    const { team, points } = scoreEnd();
    G.lastScored = { team, points };
    if (team >= 0) {
      G.score[team] += points;
      G.hammer = 1 - team;
    }
    G.endScores.push(team >= 0 ? [team === 0 ? points : 0, team === 1 ? points : 0] : [0, 0]);
    G.screen = G.end >= TOTAL_ENDS ? 'matchOver' : 'endSummary';
    if (G.screen === 'matchOver') {
      const w = G.score[0] === G.score[1] ? -1 : (G.score[0] > G.score[1] ? 0 : 1);
      say(w < 0 ? 'A tied match — honours even on the ice.' : `${TEAM[w].name} wins the match ${G.score[w]}–${G.score[1 - w]}!`, 6);
      blip(660, 0.25, 0.16); setTimeout(() => blip(880, 0.35, 0.16), 160);
    } else {
      say(team < 0 ? `Blank end. Hammer stays with ${TEAM[G.hammer].name}.`
        : `${TEAM[team].name} scores ${points}. Hammer passes to ${TEAM[G.hammer].name}.`, 5);
    }
    return;
  }
  G.turn = 1 - G.turn;
  if (stonesLeft(G.turn) === 0) G.turn = 1 - G.turn;
  G.phase = 'aim';
  G.aimAngle = 0; G.spin = 1;
  maybeAiTurn();
}

// ---- input ----
function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  const px = (e.clientX - r.left) * (canvas.width / r.width);
  const py = (e.clientY - r.top) * (canvas.height / r.height);
  return { x: (px - view.ox) / view.scale, y: (py - view.oy) / view.scale };
}
let lastPointer = null, lastPointerT = 0, spaceHeld = false;
canvas.addEventListener('pointerdown', e => {
  ensureAudio();
  const p = toWorld(e);
  lastPointer = p; lastPointerT = performance.now();
  if (G.screen === 'title') { resetMatch(); return; }
  if (G.screen === 'endSummary') { G.end++; G.screen = 'play'; startEnd(); return; }
  if (G.screen === 'matchOver') { G.screen = 'title'; return; }
  if (G.paused) { G.paused = false; return; }
  if (G.phase === 'aim' && !(G.mode === 'ai' && G.turn === 1)) {
    G.drag = { start: p, now: p };
  }
});
canvas.addEventListener('pointermove', e => {
  const p = toWorld(e);
  const now = performance.now();
  if (lastPointer && G.phase === 'moving') {
    const dt = Math.max(1, now - lastPointerT) / 1000;
    const speed = Math.hypot(p.x - lastPointer.x, p.y - lastPointer.y) / dt;
    // Fast strokes across the stone's path = sweeping effort.
    G.sweep = Math.min(1, Math.max(G.sweep, speed / 2600));
  }
  lastPointer = p; lastPointerT = now;
  if (G.drag) {
    G.drag.now = p;
    const dx = G.drag.start.x - p.x, dy = G.drag.start.y - p.y; // pull back to throw
    const pull = Math.hypot(dx, dy);
    if (pull > 14) {
      G.aimAngle = Math.atan2(dy, dx);
      G.aimPower = Math.max(0.05, Math.min(1, pull / 300));
    }
  }
});
canvas.addEventListener('pointerup', () => {
  if (G.drag && G.phase === 'aim' && G.screen === 'play') {
    const pull = Math.hypot(G.drag.start.x - G.drag.now.x, G.drag.start.y - G.drag.now.y);
    G.drag = null;
    if (pull > 26) throwStone(G.turn, G.aimAngle, G.aimPower, G.spin);
  } else G.drag = null;
});
addEventListener('keydown', e => {
  ensureAudio();
  const k = e.key.toLowerCase();
  if (k === ' ') { spaceHeld = true; e.preventDefault(); }
  if (G.screen === 'title') {
    if (k === '1') G.mode = 'ai';
    if (k === '2') G.mode = 'two';
    if (k === 'enter' || k === ' ') resetMatch();
    return;
  }
  if (k === 'p') G.paused = !G.paused;
  if (k === 'm') { muted = !muted; say(muted ? 'Sound off.' : 'Sound on.', 1.4); }
  if (k === 'r') { G.screen = 'title'; }
  if (G.screen === 'endSummary' && (k === 'enter' || k === ' ')) { G.end++; G.screen = 'play'; startEnd(); }
  if (G.screen === 'matchOver' && k === 'enter') G.screen = 'title';
  if (G.phase === 'aim' && G.screen === 'play') {
    if (k === 'arrowleft') G.aimAngle -= 0.006;
    if (k === 'arrowright') G.aimAngle += 0.006;
    if (k === 'arrowup') G.aimPower = Math.min(1, G.aimPower + 0.02);
    if (k === 'arrowdown') G.aimPower = Math.max(0.05, G.aimPower - 0.02);
    if (k === 'a') G.spin = -1;
    if (k === 'd') G.spin = 1;
    if (k === 'enter') throwStone(G.turn, G.aimAngle, G.aimPower, G.spin);
  }
});
addEventListener('keyup', e => { if (e.key === ' ') spaceHeld = false; });

// ---- update ----
let prevT = performance.now();
function update(now) {
  const dt = Math.min(0.033, (now - prevT) / 1000);
  prevT = now;
  G.time += dt;
  if (G.messageT > 0) G.messageT -= dt;
  for (const t of G.brushTrail) t.life -= dt * 0.012; // charged ice lasts the end
  G.brushTrail = G.brushTrail.filter(t => t.life > 0);
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  G.particles = G.particles.filter(p => p.life > 0);

  if (!G.paused && !G.shotMode && G.screen === 'play') {
    if (spaceHeld && G.phase === 'moving') G.sweep = Math.min(1, G.sweep + dt * 3.4);
    else G.sweep = Math.max(0, G.sweep - dt * 1.1);

    if (G.phase === 'aiAim') {
      G.aiTimer -= dt;
      if (G.aiPlan) { G.aimAngle = G.aiPlan.angle; G.aimPower = G.aiPlan.power; G.spin = G.aiPlan.spin; }
      if (G.aiTimer <= 0 && G.aiPlan) {
        const plan = G.aiPlan; G.aiPlan = null;
        throwStone(1, plan.angle, plan.power, plan.spin);
        say('Yellow delivers… sweep with Space to help it carry!', 2.6);
      }
    }
    if (G.phase === 'moving') {
      let moving = false;
      const steps = 3;
      for (let i = 0; i < steps; i++) moving = stepPhysics(dt / steps) || moving;
      const still = G.stones.every(s => !s.live || Math.hypot(s.vx, s.vy) < 2.5);
      if (!moving || still) {
        for (const s of G.stones) if (Math.hypot(s.vx, s.vy) < 2.5) { s.vx = 0; s.vy = 0; }
        G.phase = 'settle'; G.settleTimer = 0.65;
      }
    } else if (G.phase === 'settle') {
      G.settleTimer -= dt;
      if (G.settleTimer <= 0) afterThrow();
    }
  }
  draw();
  requestAnimationFrame(update);
}

// ---- drawing ----
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function drawSheet() {
  // Arena backdrop with aurora ribbons.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0a1a30'); bg.addColorStop(0.55, '#0d2742'); bg.addColorStop(1, '#081423');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    for (let x = 0; x <= W; x += 24) {
      const y = 46 + i * 26 + Math.sin(x / 260 + G.time * 0.35 + i * 1.7) * 20;
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(${90 + i * 30},255,${190 - i * 40},${0.13 - i * 0.03})`;
    ctx.lineWidth = 17 - i * 4; ctx.lineCap = 'round'; ctx.stroke();
  }
  // Wooden boards around the sheet.
  ctx.fillStyle = '#5a3d24';
  roundRect(SHEET.x - 22, SHEET.y - 22, SHEET.w + 44, SHEET.h + 44, 26); ctx.fill();
  ctx.fillStyle = '#6f4c2c';
  roundRect(SHEET.x - 14, SHEET.y - 14, SHEET.w + 28, SHEET.h + 28, 20); ctx.fill();
  // Ice.
  const ice = ctx.createLinearGradient(SHEET.x, SHEET.y, SHEET.x, SHEET.y + SHEET.h);
  ice.addColorStop(0, '#eaf6ff'); ice.addColorStop(0.5, '#d7ecfb'); ice.addColorStop(1, '#c3e0f5');
  ctx.fillStyle = ice;
  roundRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 14); ctx.fill();
  ctx.save();
  roundRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 14); ctx.clip();
  for (const p of pebbles) {
    ctx.fillStyle = `rgba(255,255,255,${p.a})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
  }
  // Centre line and hog lines.
  ctx.strokeStyle = 'rgba(70,130,190,0.5)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(SHEET.x, HOUSE.y); ctx.lineTo(SHEET.x + SHEET.w, HOUSE.y); ctx.stroke();
  ctx.strokeStyle = 'rgba(220,60,60,0.75)'; ctx.lineWidth = 7;
  for (const hx of [HOUSE.x - HOUSE.r - 130, HACK.x + 150]) {
    ctx.beginPath(); ctx.moveTo(hx, SHEET.y); ctx.lineTo(hx, SHEET.y + SHEET.h); ctx.stroke();
  }
  // House rings.
  const rings = [
    [HOUSE.r, '#2f6fb4'], [HOUSE.r * 0.72, '#ffffff'],
    [HOUSE.r * 0.44, '#d93a3a'], [HOUSE.r * 0.18, '#ffffff'],
  ];
  for (const [r, c] of rings) {
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(30,70,120,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.fillStyle = '#123a5e';
  ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, 5, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(70,130,190,0.28)'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(HACK.x, HOUSE.y, 118, 0, 7); ctx.stroke();
  ctx.strokeStyle = 'rgba(217,58,58,0.22)';
  ctx.beginPath(); ctx.arc(HACK.x, HOUSE.y, 62, 0, 7); ctx.stroke();
  ctx.save(); ctx.translate(560, HOUSE.y); ctx.rotate(-Math.PI / 2);
  ctx.font = '800 34px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(70,130,190,0.20)'; ctx.textAlign = 'center';
  ctx.fillText('A U R O R A   S T O N E S', 0, 0); ctx.restore();
  // Hack footholds.
  ctx.fillStyle = '#33475e';
  roundRect(HACK.x - 34, HACK.y - 44, 15, 34, 5); ctx.fill();
  roundRect(HACK.x - 34, HACK.y + 10, 15, 34, 5); ctx.fill();
  // Brush trail: swept, polished ice shines brighter.
  for (const t of G.brushTrail) {
    ctx.save();
    ctx.translate(t.x, t.y); ctx.rotate(t.angle);
    ctx.fillStyle = `rgba(255,255,255,${0.34 * t.life})`;
    ctx.beginPath(); ctx.ellipse(0, 0, 30, t.width / 2, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(120,190,240,${0.35 * t.life})`;
    ctx.lineWidth = 2;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(-26, i * t.width / 6); ctx.lineTo(26, i * t.width / 6); ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawStone(s, ghost = false) {
  const team = TEAM[s.team];
  ctx.save();
  ctx.translate(s.x, s.y);
  if (ghost) ctx.globalAlpha = 0.85;
  ctx.fillStyle = 'rgba(20,50,80,0.28)';
  ctx.beginPath(); ctx.ellipse(4, 7, STONE_R, STONE_R * 0.82, 0, 0, 7); ctx.fill();
  const body = ctx.createRadialGradient(-7, -8, 3, 0, 0, STONE_R + 2);
  body.addColorStop(0, '#f4f7fa'); body.addColorStop(0.55, '#b9c6d2'); body.addColorStop(1, '#71879a');
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(0, 0, STONE_R, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(40,65,90,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
  // Granite speckle.
  ctx.fillStyle = 'rgba(70,95,120,0.5)';
  for (let i = 0; i < 9; i++) {
    const a = i * 2.399 + s.angle, rr = 5 + (i % 4) * 3.6;
    ctx.beginPath(); ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr, 1.3, 0, 7); ctx.fill();
  }
  // Coloured band + handle.
  ctx.strokeStyle = team.main; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(0, 0, STONE_R - 5, 0, 7); ctx.stroke();
  ctx.rotate(s.angle);
  ctx.fillStyle = team.dark;
  roundRect(-10, -4, 20, 8, 4); ctx.fill();
  ctx.fillStyle = team.light;
  roundRect(-10, -4, 20, 3.2, 1.6); ctx.fill();
  ctx.fillStyle = '#e8eef4';
  ctx.beginPath(); ctx.arc(0, 0, 4.4, 0, 7); ctx.fill();
  ctx.restore();
}

function drawBroom(x, y, angle, team) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(64, -34); ctx.stroke();
  ctx.fillStyle = TEAM[team].main;
  roundRect(-7, -26, 15, 52, 5); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2;
  for (let i = -20; i <= 20; i += 7) {
    ctx.beginPath(); ctx.moveTo(-7, i); ctx.lineTo(8, i + 3); ctx.stroke();
  }
  ctx.restore();
}

function predictedPath() {
  // Simulate the throw (no collisions) for the dotted aim guide.
  const pts = [];
  let x = HACK.x, y = HACK.y;
  const speed = 240 + G.aimPower * 430;
  let vx = Math.cos(G.aimAngle) * speed, vy = Math.sin(G.aimAngle) * speed;
  const dt = 1 / 30;
  for (let i = 0; i < 150; i++) {
    const sp = Math.hypot(vx, vy);
    if (sp < 4) break;
    const curl = G.spin * 26 * Math.min(1, 190 / Math.max(sp, 60));
    vx += (-vy / sp) * curl * dt; vy += (vx / sp) * curl * dt;
    const ns = Math.max(0, sp - FRICTION * dt);
    const k = ns / Math.hypot(vx, vy); vx *= k; vy *= k;
    x += vx * dt; y += vy * dt;
    if (i % 3 === 0) pts.push({ x, y });
    if (x > SHEET.x + SHEET.w) break;
  }
  return pts;
}

function drawHud() {
  // Scoreboard bar.
  ctx.fillStyle = 'rgba(7,22,40,0.88)';
  roundRect(80, 24, 1440, 104, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(130,200,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
  text('AURORA STONES', 118, 58, 30, '#bfe6ff', 'left', 800);
  text(G.mode === 'ai' ? 'You (Red) vs Computer (Yellow)' : 'Two players, one sheet', 118, 96, 19, '#7fb2d9', 'left', 600);
  // Team panels.
  for (let t = 0; t < 2; t++) {
    const x = 560 + t * 330;
    const active = G.screen === 'play' && G.turn === t;
    ctx.fillStyle = active ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.05)';
    roundRect(x, 38, 300, 76, 14); ctx.fill();
    if (active) { ctx.strokeStyle = TEAM[t].main; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.fillStyle = TEAM[t].main;
    ctx.beginPath(); ctx.arc(x + 34, 76, 17, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x + 34, 76, 11, 0, 7); ctx.stroke();
    text(TEAM[t].name.toUpperCase(), x + 62, 58, 21, '#ffffff', 'left', 800);
    text(String(G.score[t]), x + 252, 74, 46, '#ffffff', 'center', 800);
    // Stones remaining as pips.
    for (let i = 0; i < STONES_PER_END; i++) {
      ctx.fillStyle = i < stonesLeft(t) ? TEAM[t].main : 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.arc(x + 66 + i * 19, 94, 6.5, 0, 7); ctx.fill();
    }
    if (G.hammer === t) text('🔨 HAMMER', x + 128, 58, 15, '#ffd76a', 'left', 800);
  }
  text(`END ${Math.min(G.end, TOTAL_ENDS)} / ${TOTAL_ENDS}`, 1405, 58, 27, '#ffffff', 'center', 800);
  const shot = scoreEnd();
  text(shot.team < 0 ? 'House empty' : `${TEAM[shot.team].name} lying ${shot.points}`,
    1405, 96, 19, shot.team < 0 ? '#7fb2d9' : TEAM[shot.team].light, 'center', 700);

  // Bottom bar: instructions / message / meters.
  ctx.fillStyle = 'rgba(7,22,40,0.88)';
  roundRect(80, 788, 1440, 88, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(130,200,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
  if (G.messageT > 0 && G.message) text(G.message, 800, 818, 25, '#eaf6ff', 'center', 700);
  let hint = '';
  if (G.screen === 'play' && G.phase === 'aim') {
    hint = (G.mode === 'ai' && G.turn === 1) ? 'Yellow is lining up…'
      : `Drag back & release to throw · A/D spin (${G.spin > 0 ? 'curls right ↷' : 'curls left ↶'}) · arrows fine-tune · Enter throws`;
  } else if (G.phase === 'moving') hint = 'SWEEP! Mouse strokes or Space — sweeping charges the ice for later stones';
  else if (G.screen === 'endSummary') hint = 'Click or press Enter for the next end';
  else if (G.screen === 'matchOver') hint = 'Click for the title screen · R restarts';
  text(hint, 800, 852, 20, '#8fc3e8', 'center', 600);

  // Power meter while aiming.
  if (G.screen === 'play' && (G.phase === 'aim' || G.phase === 'aiAim')) {
    const x = 118, y = 818, w = 250;
    text('POWER', x, y - 2, 16, '#8fc3e8', 'left', 800);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(x + 74, y - 9, w, 18, 9); ctx.fill();
    const grad = ctx.createLinearGradient(x + 74, 0, x + 74 + w, 0);
    grad.addColorStop(0, '#37d67a'); grad.addColorStop(0.65, '#ffd76a'); grad.addColorStop(1, '#e23b3b');
    ctx.fillStyle = grad;
    roundRect(x + 74, y - 9, w * G.aimPower, 18, 9); ctx.fill();
    // Draw-weight marker: power that stops on the button.
    const drawPower = (Math.sqrt(2 * FRICTION * (HOUSE.x - HACK.x)) - 240) / 430;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + 74 + w * drawPower - 2, y - 14, 4, 28);
    text('button', x + 74 + w * drawPower, y + 24, 14, '#bfe6ff', 'center', 600);
    text(Math.round(G.aimPower * 100) + '%', x + 74 + w + 34, y + 6, 20, '#ffffff', 'left', 800);
  }
  // Sweep meter while moving.
  if (G.phase === 'moving') {
    const x = 118, y = 818, w = 250;
    text('SWEEP', x, y - 2, 16, '#8fc3e8', 'left', 800);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(x + 74, y - 9, w, 18, 9); ctx.fill();
    ctx.fillStyle = '#4fc3ff';
    roundRect(x + 74, y - 9, w * G.sweep, 18, 9); ctx.fill();
    // Aurora charge meter: charged ice under the stone.
    const ax = 1180;
    text('AURORA', ax, y - 2, 16, '#7dffc4', 'left', 800);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(ax + 84, y - 9, 200, 18, 9); ctx.fill();
    const ag = ctx.createLinearGradient(ax + 84, 0, ax + 284, 0);
    ag.addColorStop(0, '#37d67a'); ag.addColorStop(0.6, '#4fc3ff'); ag.addColorStop(1, '#c77dff');
    ctx.fillStyle = ag;
    roundRect(ax + 84, y - 9, 200 * Math.min(1, G.auroraCharge), 18, 9); ctx.fill();
    if (G.auroraCharge > 0.35) text('CHARGED!', ax + 84 + 100, y + 24, 15, '#7dffc4', 'center', 800);
  }
}

function drawOverlayPanel(title, lines, accent = '#bfe6ff') {
  ctx.fillStyle = 'rgba(5,16,32,0.62)';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(8,26,48,0.94)';
  const ph = 190 + lines.length * 44; roundRect(400, 450 - ph / 2, 800, ph, 26); ctx.fill();
  ctx.strokeStyle = 'rgba(130,200,255,0.55)'; ctx.lineWidth = 3; ctx.stroke();
  text(title, 800, 450 - ph / 2 + 72, 58, accent, 'center', 800);
  lines.forEach((line, i) => text(line, 800, 450 - ph / 2 + 152 + i * 44, 25, '#eaf6ff', 'center', 600));
}

function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#081423'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);

  drawSheet();

  // Aim guide + stone at the hack.
  if (G.screen === 'play' && (G.phase === 'aim' || G.phase === 'aiAim')) {
    const pts = predictedPath();
    pts.forEach((p, i) => {
      ctx.fillStyle = `rgba(10,70,140,${0.95 - i / pts.length * 0.4})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, 7); ctx.fill();
    });
    if (pts.length) {
      const end = pts[pts.length - 1];
      ctx.strokeStyle = TEAM[G.turn].main; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(end.x, end.y, STONE_R + 5, 0, 7); ctx.stroke();
    }
    drawStone({ x: HACK.x, y: HACK.y, team: G.turn, angle: G.time * 0.4 }, true);
    if (G.drag) {
      ctx.strokeStyle = 'rgba(20,90,160,0.8)'; ctx.lineWidth = 4; ctx.setLineDash([8, 7]);
      ctx.beginPath(); ctx.moveTo(HACK.x, HACK.y); ctx.lineTo(G.drag.now.x, G.drag.now.y); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  for (const s of G.stones) if (s.live) drawStone(s);

  // Sweepers beside a moving stone.
  if (G.phase === 'moving') {
    const s = G.stones[G.stones.length - 1];
    if (s && s.live && Math.hypot(s.vx, s.vy) > 25) {
      const a = Math.atan2(s.vy, s.vx);
      const wiggle = Math.sin(G.time * 26) * (6 + G.sweep * 16);
      drawBroom(s.x + Math.cos(a) * 52 - Math.sin(a) * (34 + wiggle),
        s.y + Math.sin(a) * 52 + Math.cos(a) * (34 + wiggle), a + Math.PI / 2, s.team);
      drawBroom(s.x + Math.cos(a) * 52 + Math.sin(a) * (34 - wiggle),
        s.y + Math.sin(a) * 52 - Math.cos(a) * (34 - wiggle), a - Math.PI / 2, s.team);
    }
  }
  for (const p of G.particles) {
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.9, p.life)})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
  }

  drawHud();

  if (G.screen === 'title') {
    drawOverlayPanel('AURORA STONES', [
      'Curling under the northern lights',
      '',
      'Drag back and release to throw your stone.',
      'Sweep to charge the ice with aurora light —',
      'later stones ride the glow further and straighter.',
      'to carry it further. Closest to the button scores.',
      '',
      G.mode === 'ai' ? '▶  1  Play vs Computer      2  Two players' : '   1  Play vs Computer    ▶  2  Two players',
      'Click or press Enter to start · 4 ends · 8 stones each',
    ]);
  } else if (G.screen === 'endSummary') {
    const { team, points } = G.lastScored || { team: -1, points: 0 };
    drawOverlayPanel(`END ${G.end} COMPLETE`, [
      team < 0 ? 'Blank end — no score.' : `${TEAM[team].name} scores ${points} point${points === 1 ? '' : 's'}.`,
      '',
      `Red  ${G.score[0]}   —   ${G.score[1]}  Yellow`,
      `Hammer: ${TEAM[G.hammer].name}`,
      '',
      'Click or press Enter for the next end',
    ], team < 0 ? '#bfe6ff' : TEAM[team].light);
  } else if (G.screen === 'matchOver') {
    const w = G.score[0] === G.score[1] ? -1 : (G.score[0] > G.score[1] ? 0 : 1);
    const rows = G.endScores.map((s, i) => `End ${i + 1}:   Red ${s[0]}  ·  Yellow ${s[1]}`);
    drawOverlayPanel(w < 0 ? 'A TIED MATCH' : `${TEAM[w].name.toUpperCase()} WINS!`, [
      `Final score   Red  ${G.score[0]}  —  ${G.score[1]}  Yellow`,
      '',
      ...rows,
      '',
      'Click for the title screen',
    ], w < 0 ? '#bfe6ff' : TEAM[w].light);
  }
  if (G.paused) drawOverlayPanel('PAUSED', ['Press P or click to resume', 'R returns to the title screen']);
}

// ---- staged scenes for screenshots (?shot=start|play|end) ----
function stageShot(name) {
  G.shotMode = true;
  G.screen = 'play'; G.mode = 'ai'; G.end = 3; G.hammer = 0;
  G.score = [4, 3]; G.thrown = [5, 5]; G.turn = 0; G.phase = 'moving';
  G.message = 'End 3 — Red lying 1. Sweep to carry it to the button!';
  G.messageT = 99; G.sweep = 0.85;
  const place = (x, y, team, vx = 0, vy = 0) =>
    G.stones.push({ x, y, vx, vy, team, spin: 1, angle: x * 0.01, live: true });
  if (name === 'start') {
    G.screen = 'title'; G.stones = []; G.thrown = [0, 0]; G.score = [0, 0]; G.end = 1;
    G.message = ''; G.phase = 'aim'; G.hammer = 1;
    place(HOUSE.x - 40, HOUSE.y + 55, 0); place(HOUSE.x + 78, HOUSE.y - 62, 1);
    place(HOUSE.x + 12, HOUSE.y - 118, 0); place(HOUSE.x - 118, HOUSE.y - 30, 1);
    return;
  }
  // A busy house: guards, stones in the rings, one sliding in with sweepers.
  place(HOUSE.x - 265, HOUSE.y - 88, 1);
  place(HOUSE.x - 225, HOUSE.y + 96, 0);
  place(HOUSE.x - 58, HOUSE.y + 42, 0);
  place(HOUSE.x + 66, HOUSE.y - 74, 1);
  place(HOUSE.x + 30, HOUSE.y + 96, 1);
  place(HOUSE.x - 112, HOUSE.y - 58, 0);
  place(HOUSE.x + 118, HOUSE.y + 38, 0);
  if (name === 'end') {
    G.screen = 'endSummary'; G.phase = 'aim'; G.hammer = 1;
    G.lastScored = { team: 0, points: 2 };
    G.score = [6, 3]; G.thrown = [8, 8];
    place(HOUSE.x - 18, HOUSE.y + 14, 0);
    G.message = 'Red scores 2. Hammer passes to Yellow.';
    return;
  }
  // play: red stone sliding toward the house, brush trail behind the brooms.
  const s = { x: HOUSE.x - 430, y: HOUSE.y + 128, vx: 240, vy: -46, team: 0, spin: 1, angle: 0.7, live: true };
  G.stones.push(s);
  for (let i = 0; i < 26; i++) {
    G.brushTrail.push({
      x: s.x + 58 - i * 17, y: s.y - 11 + i * 3.4 + Math.sin(i * 1.4) * 9,
      life: 1 - i / 34, width: 58, angle: -0.19,
    });
  }
  for (let i = 0; i < 40; i++) {
    G.particles.push({
      x: s.x + 40 + (Math.random() - 0.5) * 130, y: s.y + (Math.random() - 0.5) * 90,
      vx: 0, vy: 0, life: 0.9, r: 1.6 + Math.random() * 2.4,
    });
  }
}
const shot = new URLSearchParams(location.search).get('shot');
if (shot) stageShot(shot);

requestAnimationFrame(update);
