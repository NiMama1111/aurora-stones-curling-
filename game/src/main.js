// Aurora Stones — Aurora Charge Curling, with Bobo the calico sweeper cat.
// Bobo (cream calico, pink bow) sweeps beside every moving stone, and her
// pink Cat Paw Lucky Stone pad appears once per end: the first stone to ride
// over the paw print gets a full aurora charge and carries further.
// Sweep to charge the ice with aurora light: charged ice lasts the whole end,
// and later stones riding the glow glide further and curl less. Call your
// shot (Draw / Guard / Takeout / Freeze / Raise), mind the free-guard rule,
// and win by measured centimetres. Drag back and release to throw; sweep
// with fast mouse strokes or hold Space. Eight stones each per end, hammer
// to the team that did not score.
const canvas = document.getElementById('game');
let ctx = canvas.getContext('2d'); // swapped briefly when caching layers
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
const CM_PER_PX = 1.06;       // house radius 172px ≈ 183cm (real 12-foot house)
const HOG_X = HOUSE.x - HOUSE.r - 130;
const AI_LEVELS = [
  { name: 'Rookie', err: 0.038, powerErr: 0.075, takeout: 0.35 },
  { name: 'Pro', err: 0.017, powerErr: 0.038, takeout: 0.8 },
  { name: 'Champion', err: 0.006, powerErr: 0.016, takeout: 1 },
];
const CALLS = [
  { id: 'draw', name: 'Draw', key: '1', desc: 'Stop in the house, closest to the button' },
  { id: 'guard', name: 'Guard', key: '2', desc: 'Park in front of the house to protect shot stone' },
  { id: 'takeout', name: 'Takeout', key: '3', desc: 'Hit their best stone out of the house' },
  { id: 'freeze', name: 'Freeze', key: '4', desc: 'Stop touching their shot stone' },
  { id: 'raise', name: 'Raise', key: '5', desc: 'Tap your own stone closer to the button' },
];
const TEAM = [
  { name: 'Red', main: '#e23b3b', dark: '#8f1d1d', light: '#ff8a7a' },
  { name: 'Yellow', main: '#f2b705', dark: '#9a7200', light: '#ffe27a' },
];
// Ice conditions: one is rolled per end. friction scales base friction,
// decay scales how fast aurora charge fades, charge scales trail strength.
const ICE_CONDITIONS = [
  { id: 'pristine', name: 'Pristine Pebble', friction: 1, decay: 1, charge: 1, note: 'true ice, honest curl' },
  { id: 'frosty', name: 'Frosty', friction: 1.18, decay: 0.7, charge: 0.85, note: 'heavy ice — throw firmer, glow lasts longer' },
  { id: 'slick', name: 'Slick', friction: 0.82, decay: 1.5, charge: 1.1, note: 'fast ice — ease off, glow fades sooner' },
  { id: 'storm', name: 'Aurora Storm', friction: 0.94, decay: 0.45, charge: 1.45, note: 'the sky is charging the sheet — ride the glow!' },
];
// Tactical puzzles: one stone, one job. Stones are [x-off, y-off, team]
// relative to the house centre. judge() returns 0..3 stars.
const PUZZLES = [
  { name: 'Guard the Shot', goal: 'Park a guard in front of your shot stone',
    stones: [[-30, 20, 0], [70, -80, 1]],
    judge: (s) => inGuardZone(s) && Math.abs(s.y - (HOUSE.y + 20)) < 90 ? (Math.abs(s.y - (HOUSE.y + 20)) < 40 ? 3 : 2) : (inGuardZone(s) ? 1 : 0) },
  { name: 'Clear the House', goal: 'Take their shot stone out of the house',
    stones: [[-20, 10, 1], [90, 70, 1], [-260, -70, 0]],
    judge: (s, before) => {
      const t = before[0];
      return !t.live || dist(t, HOUSE) > HOUSE.r ? (s.live && dist(s, HOUSE) <= HOUSE.r ? 3 : 2) : 0;
    } },
  { name: 'Freeze On It', goal: 'Stop touching their shot stone',
    stones: [[-15, -25, 1], [85, 60, 0]],
    judge: (s, before) => {
      const d = dist(s, before[0]);
      return d < STONE_R * 2 + 14 ? 3 : d < STONE_R * 2 + 55 ? 2 : d < STONE_R * 2 + 110 ? 1 : 0;
    } },
  { name: 'Raise It In', goal: 'Tap your stone closer to the button',
    stones: [[-150, 30, 0], [40, -60, 1]],
    judge: (s, before) => {
      const moved = before[0].startDist - dist(before[0], HOUSE);
      return moved > 95 ? 3 : moved > 55 ? 2 : moved > 18 ? 1 : 0;
    } },
  { name: 'Ride the Glow', goal: 'Use the charged lane to reach the button',
    stones: [[95, -95, 1]], glowLane: true,
    judge: (s) => {
      const cm = dist(s, HOUSE) * CM_PER_PX;
      return cm < 45 ? 3 : cm < 95 ? 2 : cm < 170 ? 1 : 0;
    } },
  { name: 'Last Stone Wins', goal: 'Down 1, last stone: score 2 to steal the end',
    stones: [[-35, 15, 1], [55, 55, 1], [-95, -75, 0]],
    judge: (s) => {
      const sc = scoreEnd();
      return sc.team === 0 && sc.points >= 2 ? 3 : sc.team === 0 ? 2 : bestStone(0) === s ? 1 : 0;
    } },
];

let view = { scale: 1, ox: 0, oy: 0 };
function resize() {
  // Cap the backing store at 1920x1080: the sheet is 1600x900 logical, so
  // rendering at full 2x DPR on a big monitor just burns fill-rate.
  const dpr = Math.min(window.devicePixelRatio || 1, 2,
    1920 / Math.max(1, innerWidth), 1080 / Math.max(1, innerHeight));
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
// Pre-render the 2600 pebbles once; redrawing them every frame was pure waste.
const pebbleLayer = document.createElement('canvas');
pebbleLayer.width = W; pebbleLayer.height = H;
{
  const pc = pebbleLayer.getContext('2d');
  for (const p of pebbles) {
    pc.fillStyle = `rgba(255,255,255,${p.a})`;
    pc.beginPath(); pc.arc(p.x, p.y, p.r, 0, 7); pc.fill();
  }
}
// Cached bulb halo sprites (one per colour) instead of ~52 radial
// gradients created fresh every frame.
const haloSprites = {};
function haloSprite(col) {
  if (!haloSprites[col]) {
    const c = document.createElement('canvas'); c.width = c.height = 68;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(34, 34, 2, 34, 34, 34);
    grad.addColorStop(0, `rgba(${col},0.85)`);
    grad.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = grad; g.fillRect(0, 0, 68, 68);
    haloSprites[col] = c;
  }
  return haloSprites[col];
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
  mode: 'ai',             // ai | two | practice
  demo: false,            // quick 2-end match vs AI
  aiLevel: 1,             // 0 Rookie | 1 Pro | 2 Champion
  totalEnds: TOTAL_ENDS,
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
  call: 0,                // selected shot call index into CALLS
  callStats: CALLS.map(() => ({ att: 0, hit: 0 })),
  pendingCall: null,      // snapshot taken at throw time, judged in afterThrow
  preThrow: null,         // stone positions before the throw (free-guard rule)
  callResult: '',         // last judged call, shown in the coach strip
  sweepSavedPx: 0,        // estimated extra carry from sweeping this stone
  lastSweepSavedCm: 0,
  measured: [],           // closest stones to the button, in cm, at end finish
  ice: ICE_CONDITIONS[0], // rolled per end
  iceIndex: 0,
  help: false,            // H overlay
  releaseT: 0,            // delivery animation timer after a throw
  puzzle: -1,             // active puzzle index, -1 = none
  puzzleStars: PUZZLES.map(() => 0),
  puzzleResult: '',
  ladder: [false, false, false], // AI levels beaten (championship ladder)
  paw: null,              // Cat Paw Lucky Stone pad {x,y,used}, once per end
  showMeasure: false,     // draw measured cm lines to the closest stones
};
function iceFriction() { return FRICTION * G.ice.friction; }
// Ladder + puzzle stars persist where storage exists (file:// may refuse).
function saveProgress() {
  try {
    localStorage.setItem('aurora-stones-progress',
      JSON.stringify({ ladder: G.ladder, stars: G.puzzleStars }));
  } catch { /* memory only */ }
}
function loadProgress() {
  try {
    const d = JSON.parse(localStorage.getItem('aurora-stones-progress') || 'null');
    if (d) {
      if (Array.isArray(d.ladder)) G.ladder = d.ladder.map(Boolean);
      if (Array.isArray(d.stars)) G.puzzleStars = PUZZLES.map((_, i) => d.stars[i] | 0);
    }
  } catch { /* memory only */ }
}
loadProgress();

function announce(text) { statusEl.textContent = text; }
function say(text, seconds = 3.2) { G.message = text; G.messageT = seconds; announce(text); }

function resetMatch() {
  G.end = 1; G.hammer = 1; G.score = [0, 0]; G.endScores = [];
  G.totalEnds = G.demo ? 2 : TOTAL_ENDS;
  G.callStats = CALLS.map(() => ({ att: 0, hit: 0 }));
  G.callResult = ''; G.measured = [];
  G.screen = 'play';
  startEnd();
}
function startEnd() {
  G.stones = []; G.thrown = [0, 0]; G.brushTrail = []; G.particles = []; G.auroraCharge = 0; G.auroraSeen = false;
  G.showMeasure = false;
  // Bobo's Cat Paw Lucky Stone pad: one pink paw print per end, off the
  // direct line so riding it is a choice, not a freebie.
  G.paw = {
    x: HOUSE.x - 470 + Math.random() * 200,
    y: HOUSE.y + (Math.random() < 0.5 ? -1 : 1) * (118 + Math.random() * 78),
    used: false,
  };
  // Roll the ice for this end (practice keeps the chosen sheet).
  if (G.mode !== 'practice' && G.puzzle < 0) G.iceIndex = Math.floor(Math.random() * ICE_CONDITIONS.length);
  G.ice = ICE_CONDITIONS[G.iceIndex];
  G.pendingCall = null; G.preThrow = null; G.sweepSavedPx = 0;
  G.turn = 1 - G.hammer;
  if (G.mode === 'practice') { G.turn = 0; G.thrown[1] = STONES_PER_END; }
  G.phase = 'aim'; G.aimAngle = 0; G.aimPower = 0.52; G.spin = 1; G.drag = null;
  say(G.mode === 'practice'
    ? `Practice ice (${G.ice.name}) — keys 1-5 call, I changes ice, sweep to charge the glow.`
    : `End ${G.end} of ${G.totalEnds} · Ice: ${G.ice.name} — ${G.ice.note}. ${TEAM[G.turn].name} to throw, ${TEAM[G.hammer].name} has the hammer.`, 4.2);
  maybeAiTurn();
}

// ---- tactical puzzles: one stone, one job, star rating ----
function startPuzzle(i) {
  const pz = PUZZLES[i];
  G.puzzle = i; G.mode = 'practice'; G.demo = false;
  G.screen = 'play'; G.end = 1; G.totalEnds = 1; G.hammer = 0;
  G.score = [0, 0]; G.endScores = []; G.callResult = ''; G.puzzleResult = '';
  G.iceIndex = pz.glowLane ? 3 : 0; G.ice = ICE_CONDITIONS[G.iceIndex];
  startEnd();
  G.puzzle = i; // startEnd keeps puzzle ice; restore index for judging
  G.stones = pz.stones.map(([dx, dy, team]) => ({
    x: HOUSE.x + dx, y: HOUSE.y + dy, vx: 0, vy: 0, team,
    spin: 1, angle: dx * 0.01, live: true, startDist: Math.hypot(dx, dy),
  }));
  G.puzzleBefore = G.stones.slice();
  if (pz.glowLane) {
    // A pre-charged aurora lane curving into the house.
    for (let k = 0; k < 46; k++) {
      const t = k / 45;
      G.brushTrail.push({
        x: HACK.x + 190 + t * (HOUSE.x - HACK.x - 210),
        y: HOUSE.y + 118 - t * 118 + Math.sin(t * 5.2) * 16,
        life: 1, width: 62, angle: -0.11, charge: 1,
      });
    }
  }
  G.thrown = [STONES_PER_END - 1, STONES_PER_END];
  G.turn = 0; G.phase = 'aim';
  say(`Puzzle ${i + 1}/${PUZZLES.length}: ${pz.name} — ${pz.goal}. One stone.`, 5);
}
function judgePuzzle(thrownStone) {
  const pz = PUZZLES[G.puzzle];
  if (!pz || !thrownStone) return;
  const stars = Math.max(0, Math.min(3, pz.judge(thrownStone, G.puzzleBefore || [])));
  G.puzzleStars[G.puzzle] = Math.max(G.puzzleStars[G.puzzle], stars);
  saveProgress();
  G.puzzleResult = stars
    ? `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}  ${pz.name} solved!`
    : `☆☆☆  ${pz.name} missed — ${pz.goal}.`;
  say(`${G.puzzleResult}  Click for the next puzzle, R for the menu.`, 6);
  if (stars) { blip(660, 0.2, 0.15); setTimeout(() => blip(990, 0.3, 0.15), 140); }
}

// ---- shot calls, free guard, measured finish, coach ----
function inGuardZone(s) {
  return s.live && s.x > HOG_X && s.x < HOUSE.x && dist(s, HOUSE) > HOUSE.r
    && Math.abs(s.y - HOUSE.y) < HOUSE.r;
}
function bestStone(team, inHouseOnly = true) {
  return G.stones.filter(s => s.live && s.team === team && (!inHouseOnly || dist(s, HOUSE) <= HOUSE.r + STONE_R))
    .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE))[0] || null;
}
function callTarget(team = G.turn) {
  const oppBest = bestStone(1 - team);
  const ownBest = bestStone(team, false);
  switch (CALLS[G.call].id) {
    case 'guard': {
      const shot = bestStone(team) || oppBest;
      return { x: HOUSE.x - HOUSE.r - 78, y: shot ? shot.y : HOUSE.y, label: 'guard here' };
    }
    case 'takeout':
      return oppBest ? { x: oppBest.x, y: oppBest.y, label: 'take it out' }
        : { x: HOUSE.x, y: HOUSE.y, label: 'no target — draw' };
    case 'freeze':
      return oppBest ? { x: oppBest.x - STONE_R * 2 - 4, y: oppBest.y, label: 'freeze on it' }
        : { x: HOUSE.x, y: HOUSE.y, label: 'no target — draw' };
    case 'raise':
      return ownBest && dist(ownBest, HOUSE) > 30
        ? { x: ownBest.x, y: ownBest.y, label: 'raise it in' }
        : { x: HOUSE.x, y: HOUSE.y, label: 'no stone to raise — draw' };
    default:
      return { x: HOUSE.x, y: HOUSE.y, label: 'the button' };
  }
}
function selectCall(i, autoAim = true) {
  G.call = i;
  if (!autoAim || G.screen !== 'play' || G.phase !== 'aim') return;
  if (G.mode === 'ai' && G.turn === 1) return;
  const t = callTarget();
  const d = Math.hypot(t.x - HACK.x, t.y - HACK.y);
  const factor = { draw: 1.0, guard: 1.0, takeout: 1.28, freeze: 1.03, raise: 1.12 }[CALLS[i].id];
  G.spin = t.y > HOUSE.y + 12 ? -1 : 1;
  G.aimAngle = Math.atan2(t.y - HACK.y, t.x - HACK.x) + G.spin * 0.028;
  G.aimPower = Math.max(0.08, Math.min(1, (Math.sqrt(2 * iceFriction() * d) * factor - 240) / 430));
  say(`${CALLS[i].name} called — ${CALLS[i].desc}.`, 2.4);
}
function judgeCall() {
  const p = G.pendingCall;
  G.pendingCall = null;
  if (!p || p.team !== 0 && G.mode === 'ai') return;
  const last = G.stones[G.stones.length - 1];
  let hit = false, note = '';
  const cm = px => Math.round(px * CM_PER_PX);
  switch (p.id) {
    case 'draw':
      hit = !!(last && last.live && dist(last, HOUSE) <= HOUSE.r);
      note = last && last.live ? `${cm(dist(last, HOUSE))}cm from the button` : 'stone lost';
      break;
    case 'guard':
      hit = !!(last && inGuardZone(last));
      note = hit ? 'guard set' : 'not guarding the house';
      break;
    case 'takeout': {
      const t = p.target;
      hit = !t || !t.live || dist(t, HOUSE) > HOUSE.r;
      note = hit ? 'their stone is gone' : 'their stone still counts';
      break;
    }
    case 'freeze':
      hit = !!(last && last.live && p.target && dist(last, p.target) < STONE_R * 2 + 26);
      note = last && p.target ? `${cm(Math.max(0, dist(last, p.target) - STONE_R * 2))}cm gap` : 'no freeze';
      break;
    case 'raise': {
      const t = p.target;
      hit = !!(t && t.live && dist(t, HOUSE) < p.targetDist - 24);
      note = t && t.live ? `raised to ${cm(dist(t, HOUSE))}cm` : 'raise missed';
      break;
    }
  }
  const st = G.callStats[p.index];
  st.att++; if (hit) st.hit++;
  G.callResult = `${hit ? '✓' : '✗'} ${CALLS[p.index].name} ${hit ? 'made' : 'missed'} — ${note}`
    + (G.lastSweepSavedCm > 4 ? ` · sweep saved ~${G.lastSweepSavedCm}cm` : '');
  if (hit) { blip(740, 0.14, 0.12); setTimeout(() => blip(990, 0.2, 0.12), 110); }
}
function enforceFreeGuard() {
  // First four stones of the end: opponent guards cannot be removed.
  // Simplified ruling — the guard is restored and the thrown stone is removed.
  if (!G.preThrow || G.preThrow.totalThrown > 4) return false;
  const last = G.stones[G.stones.length - 1];
  for (const pre of G.preThrow.stones) {
    if (pre.s.team === G.preThrow.team || !pre.guard) continue;
    if (!pre.s.live || !inGuardZone(pre.s)) {
      pre.s.live = true; pre.s.x = pre.x; pre.s.y = pre.y; pre.s.vx = 0; pre.s.vy = 0;
      if (last && last !== pre.s) { last.live = false; last.vx = 0; last.vy = 0; }
      say('Free-guard rule! Guards are protected for the first four stones — guard restored, thrown stone removed.', 4.2);
      blip(240, 0.25, 0.16, 'square');
      return true;
    }
  }
  return false;
}
function measuredFinish() {
  return G.stones.filter(s => s.live && dist(s, HOUSE) <= HOUSE.r)
    .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE))
    .slice(0, 3)
    .map(s => ({ team: s.team, cm: Math.round(dist(s, HOUSE) * CM_PER_PX) }));
}
let coverageCache = { t: -1, v: 0 };
function chargedCoverage() {
  // Share of the playing lane covered by charged ice, sampled on a grid.
  // Cached: grid x trail was ~144 x thousands of hypot() every frame.
  if (G.time - coverageCache.t < 0.5) return coverageCache.v;
  coverageCache.t = G.time;
  if (!G.brushTrail.length) { coverageCache.v = 0; return 0; }
  let hit = 0, total = 0;
  for (let x = HOG_X; x < HOUSE.x + HOUSE.r; x += 46) {
    for (let y = HOUSE.y - HOUSE.r; y <= HOUSE.y + HOUSE.r; y += 46) {
      total++;
      if (G.brushTrail.some(t => Math.abs(x - t.x) < t.width && Math.abs(y - t.y) < t.width && Math.hypot(x - t.x, y - t.y) < t.width)) hit++;
    }
  }
  coverageCache.v = total ? hit / total : 0;
  return coverageCache.v;
}
function winChanceRed() {
  const diff = G.score[0] - G.score[1];
  const endsLeft = Math.max(0, G.totalEnds - G.end + (G.screen === 'play' ? 1 : 0));
  const shot = scoreEnd();
  let edge = diff * 1.15 + (G.hammer === 0 ? 0.35 : -0.35)
    + (shot.team === 0 ? shot.points * 0.4 : shot.team === 1 ? -shot.points * 0.4 : 0);
  if (endsLeft === 0) return diff > 0 ? 100 : diff < 0 ? 0 : 50;
  return Math.round(100 / (1 + Math.exp(-edge / Math.sqrt(endsLeft))));
}
function coachTip() {
  const shot = scoreEnd();
  const cov = Math.round(chargedCoverage() * 100);
  const stonesThrown = G.thrown[0] + G.thrown[1];
  if (stonesThrown < 4 && bestStone(G.turn)) return 'Coach: your stone is shot — call Guard (2) and hide it. Free guards are protected.';
  if (shot.team === 1 - G.turn && shot.points >= 2) return 'Coach: they lie 2 — Takeout (3) their shot stone before it grows.';
  if (shot.team === 1 - G.turn) return 'Coach: Freeze (4) on their shot stone, or Takeout (3) if you have the weight.';
  if (G.paw && !G.paw.used) return 'Coach: 🐾 ride over Bobo\'s paw print for a full charge!';
  if (cov > 22) return `Coach: charged ice covers ${cov}% of the lane — ride the glow, take weight off.`;
  if (G.hammer === G.turn && stonesLeft(G.turn) === 1) return 'Coach: hammer stone — Draw (1) for the win, sweep hard to charge the line.';
  return 'Coach: sweep early to charge a glowing highway for your later stones.';
}
function stonesLeft(team) { return STONES_PER_END - G.thrown[team]; }
function currentStonePos() { return { x: HACK.x, y: HACK.y }; }

function throwStone(team, angle, power, spin) {
  // Snapshot for free-guard ruling and shot-call judging.
  G.preThrow = {
    team, totalThrown: G.thrown[0] + G.thrown[1] + 1,
    stones: G.stones.map(s => ({ s, x: s.x, y: s.y, guard: inGuardZone(s) })),
  };
  const target = CALLS[G.call].id === 'raise' ? bestStone(team, false) : bestStone(1 - team);
  G.pendingCall = {
    index: G.call, id: CALLS[G.call].id, team, target,
    targetDist: target ? dist(target, HOUSE) : 0,
  };
  G.sweepSavedPx = 0;
  const speed = 240 + power * 430;
  // Where this stone would stop with no sweeping and no charged ice.
  G.throwDir = { x: Math.cos(angle), y: Math.sin(angle) };
  G.noSweepDist = speed * speed / (2 * iceFriction());
  G.releaseT = 0.45; // delivery animation: ring + crouch at the hack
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
  const lvl = AI_LEVELS[G.aiLevel];
  let tx = HOUSE.x + (Math.random() * 70 - 35), ty = HOUSE.y + (Math.random() * 90 - 45), takeout = false;
  if (reds.length && (!yellows.length || dist(reds[0], HOUSE) < dist(yellows[0], HOUSE))
      && Math.random() < lvl.takeout) {
    tx = reds[0].x; ty = reds[0].y; takeout = true;
  } else if (yellows.length && G.aiLevel === 2 && Math.random() < 0.6) {
    // Champion guards its shot stone.
    tx = HOUSE.x - HOUSE.r - 78; ty = yellows[0].y;
  }
  const dx = tx - HACK.x, dy = ty - HACK.y;
  const d = Math.hypot(dx, dy);
  const spin = dy > 10 ? -1 : 1;
  // Aim off-line to allow for curl, pick speed from friction maths + margin.
  const angle = Math.atan2(dy, dx) + spin * 0.028 + (Math.random() - 0.5) * 2 * lvl.err;
  const want = Math.sqrt(2 * iceFriction() * d) * (takeout ? 1.22 : 1.015)
    * (1 + (Math.random() - 0.5) * 2 * lvl.powerErr);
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
        if (Math.abs(s.x - t.x) > t.width || Math.abs(s.y - t.y) > t.width) continue;
        const dd = Math.hypot(s.x - t.x, s.y - t.y);
        if (dd < t.width) charge = Math.max(charge, (t.charge || 0.5) * (1 - dd / t.width) * Math.min(1, t.life));
      }
      // Cat Paw Lucky Stone: riding over Bobo's paw print charges the stone.
      if (G.paw && !G.paw.used && Math.hypot(s.x - G.paw.x, s.y - G.paw.y) < 58) {
        charge = Math.max(charge, 1);
        if (sweeping && speed > 40) {
          G.paw.used = true;
          say('🐾 Cat Paw Lucky Stone! Bobo\'s paw print charges the stone — it carries further!', 3.6);
          blip(880, 0.18, 0.14); setTimeout(() => blip(1174, 0.24, 0.14), 120);
          for (let k = 0; k < 30; k++) {
            const ang = Math.random() * Math.PI * 2, sp = 50 + Math.random() * 150;
            G.particles.push({ x: G.paw.x, y: G.paw.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
              life: 0.5 + Math.random() * 0.5, r: 1.8 + Math.random() * 2.8,
              color: k % 2 ? '255,150,200' : '125,255,196' });
          }
          G.brushTrail.push({ x: G.paw.x, y: G.paw.y, life: 1, width: 74, angle: Math.atan2(s.vy, s.vx), charge: 1.2 });
        }
      }
      if (sweeping) {
        G.auroraCharge = charge;
        if (charge > 0.35 && !G.auroraSeen) { G.auroraSeen = true; say('Aurora charge! Charged ice carries the stone further and straightens its curl.', 3.4); }
      }
      const baseFriction = sweeping
        ? iceFriction() - (iceFriction() - SWEPT_FRICTION * G.ice.friction) * G.sweep
        : iceFriction();
      const friction = baseFriction * (1 - 0.45 * charge * G.ice.charge);
      // Estimated extra carry bought by sweeping + charged ice, in px.
      if (sweeping && speed > 30) G.sweepSavedPx += ((iceFriction() - friction) / iceFriction()) * speed * dt * 0.32;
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
        // Space trail stamps ~20px apart and cap the lane: pushing one per
        // physics substep (180/s, kept all end) grew to thousands of
        // shadow-blurred ellipses per frame and tanked the frame rate.
        const lastT = G.brushTrail[G.brushTrail.length - 1];
        if (!lastT || Math.hypot(fx - lastT.x, fy - lastT.y) > 26) {
          G.brushTrail.push({ x: fx, y: fy, life: 1, width: 30 + G.sweep * 34, angle: Math.atan2(s.vy, s.vx), charge: Math.min(1.2, (0.35 + G.sweep * 0.65) * G.ice.charge) });
          if (G.brushTrail.length > 280) G.brushTrail.splice(0, G.brushTrail.length - 280);
        }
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
          const hitPower = Math.abs(vn);
          clack(Math.min(0.6, hitPower / 380));
          if (hitPower > 130) blip(180 + hitPower * 0.7, 0.12, 0.1, 'triangle');
          const burst = Math.min(26, 8 + Math.floor(hitPower / 14));
          for (let k = 0; k < burst; k++) {
            const ang = Math.random() * Math.PI * 2, sp = 40 + Math.random() * hitPower * 0.55;
            G.particles.push({
              x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
              vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
              life: 0.35 + Math.random() * 0.45, r: 1.4 + Math.random() * 2.6,
              color: k % 3 === 0 ? '125,255,196' : '255,255,255',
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
  if (last && last.live && last.x < HOG_X) {
    const touched = G.stones.some(s => s !== last && s.live && dist(s, last) < STONE_R * 2 + 3);
    if (!touched) { last.live = false; say('Short of the hog line — stone removed.', 2.4); }
  }
  // Final saved distance: actual travel along the throw line vs no-sweep stop.
  if (last && G.throwDir) {
    const travelled = (last.x - HACK.x) * G.throwDir.x + (last.y - HACK.y) * G.throwDir.y;
    G.lastSweepSavedCm = Math.max(0, Math.round((travelled - G.noSweepDist) * CM_PER_PX));
  } else G.lastSweepSavedCm = Math.round(G.sweepSavedPx * CM_PER_PX);
  const guardRuled = enforceFreeGuard();
  if (!guardRuled) judgeCall(); else G.pendingCall = null;
  G.preThrow = null;
  if (G.puzzle >= 0) {
    judgePuzzle(last);
    G.screen = 'puzzleDone';
    return;
  }
  if (stonesLeft(0) === 0 && stonesLeft(1) === 0) {
    const { team, points } = scoreEnd();
    G.lastScored = { team, points };
    G.measured = measuredFinish();
    if (team >= 0) {
      G.score[team] += points;
      G.hammer = 1 - team;
    }
    G.endScores.push(team >= 0 ? [team === 0 ? points : 0, team === 1 ? points : 0] : [0, 0]);
    G.screen = G.end >= G.totalEnds ? 'matchOver' : 'endSummary';
    if (G.screen === 'matchOver') {
      const w = G.score[0] === G.score[1] ? -1 : (G.score[0] > G.score[1] ? 0 : 1);
      // Championship ladder: beating an AI level ticks it off for good.
      if (w === 0 && G.mode === 'ai' && !G.demo && !G.ladder[G.aiLevel]) {
        G.ladder[G.aiLevel] = true; saveProgress();
        G.ladderNote = G.ladder.every(Boolean)
          ? '🏆 CHAMPION — you beat Rookie, Pro and Champion!'
          : `Ladder: ${AI_LEVELS[G.aiLevel].name} beaten (${G.ladder.filter(Boolean).length}/3)`;
      } else G.ladderNote = '';
      say(w < 0 ? 'A tied match — honours even on the ice.' : `${TEAM[w].name} wins the match ${G.score[w]}–${G.score[1 - w]}!`, 6);
      blip(660, 0.25, 0.16); setTimeout(() => blip(880, 0.35, 0.16), 160);
    } else {
      say(team < 0 ? `Blank end. Hammer stays with ${TEAM[G.hammer].name}.`
        : `${TEAM[team].name} scores ${points}. Hammer passes to ${TEAM[G.hammer].name}.`, 5);
    }
    return;
  }
  if (G.mode === 'practice') G.turn = 0;
  else {
    G.turn = 1 - G.turn;
    if (stonesLeft(G.turn) === 0) G.turn = 1 - G.turn;
  }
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
function callButtonRect(i) { return { x: 330 + i * 188, y: 762, w: 178, h: 24 }; }
function titleButtonRect(i) { return { x: 500, y: 424 + i * 50, w: 600, h: 42 }; }
const TITLE_MENU = [
  { label: () => `▶  Match vs Computer — ${AI_LEVELS[G.aiLevel].name}  (4 ends)`, act: () => { G.puzzle = -1; G.mode = 'ai'; G.demo = false; resetMatch(); } },
  { label: () => `▶  Demo quick match — ${AI_LEVELS[G.aiLevel].name}  (2 ends)`, act: () => { G.puzzle = -1; G.mode = 'ai'; G.demo = true; resetMatch(); } },
  { label: () => `▶  Tactical puzzles — ${G.puzzleStars.reduce((a, b) => a + b, 0)}/${PUZZLES.length * 3} stars`, act: () => startPuzzle(G.puzzleStars.findIndex(s => s < 3) < 0 ? 0 : G.puzzleStars.findIndex(s => s < 3)) },
  { label: () => '▶  Practice ice — call shots, charge the glow', act: () => { G.puzzle = -1; G.mode = 'practice'; G.demo = false; resetMatch(); } },
  { label: () => '▶  Two players, one sheet  (4 ends)', act: () => { G.puzzle = -1; G.mode = 'two'; G.demo = false; resetMatch(); } },
  { label: () => `Opponent: ${AI_LEVELS[G.aiLevel].name}  —  click / press 7·8·9 to change`, act: () => { G.aiLevel = (G.aiLevel + 1) % 3; } },
];
function inRect(p, r) { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }
canvas.addEventListener('pointerdown', e => {
  ensureAudio();
  const p = toWorld(e);
  lastPointer = p; lastPointerT = performance.now();
  if (G.screen === 'title') {
    for (let i = 0; i < TITLE_MENU.length; i++) {
      if (inRect(p, titleButtonRect(i))) { TITLE_MENU[i].act(); return; }
    }
    return;
  }
  if (G.screen === 'play' && G.phase === 'aim' && !(G.mode === 'ai' && G.turn === 1)) {
    for (let i = 0; i < CALLS.length; i++) {
      if (inRect(p, callButtonRect(i))) { selectCall(i); return; }
    }
  }
  if (G.help) { G.help = false; return; }
  if (G.screen === 'puzzleDone') { startPuzzle((G.puzzle + 1) % PUZZLES.length); return; }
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
    if (k === '1') { G.mode = 'ai'; G.demo = false; }
    if (k === '2') { G.mode = 'two'; G.demo = false; }
    if (k === '3') { G.mode = 'ai'; G.demo = true; }
    if (k === '4') { G.mode = 'practice'; G.demo = false; }
    if (k === '7') G.aiLevel = 0;
    if (k === '8') G.aiLevel = 1;
    if (k === '9') G.aiLevel = 2;
    if (k === 'enter' || k === ' ') resetMatch();
    return;
  }
  if (k === 'p') G.paused = !G.paused;
  if (k === 'h') G.help = !G.help;
  if (k === 'm') { muted = !muted; say(muted ? 'Sound off.' : 'Sound on.', 1.4); }
  if (k === 'r') { G.puzzle = -1; G.screen = 'title'; }
  if (k === 'i' && G.mode === 'practice' && G.puzzle < 0 && G.phase === 'aim') {
    G.iceIndex = (G.iceIndex + 1) % ICE_CONDITIONS.length;
    G.ice = ICE_CONDITIONS[G.iceIndex];
    say(`Ice: ${G.ice.name} — ${G.ice.note}.`, 2.6);
  }
  if (G.screen === 'puzzleDone' && (k === 'enter' || k === ' ')) startPuzzle((G.puzzle + 1) % PUZZLES.length);
  if (G.screen === 'endSummary' && (k === 'enter' || k === ' ')) { G.end++; G.screen = 'play'; startEnd(); }
  if (G.screen === 'matchOver' && k === 'enter') G.screen = 'title';
  if (G.phase === 'aim' && G.screen === 'play') {
    const callIdx = CALLS.findIndex(c => c.key === k);
    if (callIdx >= 0 && !(G.mode === 'ai' && G.turn === 1)) selectCall(callIdx);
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
  for (const t of G.brushTrail) t.life -= dt * 0.012 * G.ice.decay; // charged ice lasts the end
  if (G.releaseT > 0) G.releaseT -= dt;
  G.brushTrail = G.brushTrail.filter(t => t.life > 0);
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  G.particles = G.particles.filter(p => p.life > 0);
  if (G.particles.length > 260) G.particles.splice(0, G.particles.length - 260);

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
function roundRect(x, y, w, h, r, g = ctx) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function text(str, x, y, size, color, align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

// Static arena (backdrop, boards, ice, pebbles) pre-rendered once; only
// the animated aurora, lights, trail and paw are drawn per frame.
let sheetLayer = null;
let trailLayer = null, trailLayerT = -1;
let sheetDyn = null, sheetDynT = -1;
function buildSheetLayer() {
  sheetLayer = document.createElement('canvas');
  sheetLayer.width = W; sheetLayer.height = H;
  const c = sheetLayer.getContext('2d');
  const bg = c.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0a1a30'); bg.addColorStop(0.55, '#0d2742'); bg.addColorStop(1, '#081423');
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  c.fillStyle = '#5a3d24';
  roundRect(SHEET.x - 22, SHEET.y - 22, SHEET.w + 44, SHEET.h + 44, 26, c); c.fill();
  c.fillStyle = '#6f4c2c';
  roundRect(SHEET.x - 14, SHEET.y - 14, SHEET.w + 28, SHEET.h + 28, 20, c); c.fill();
  const ice = c.createLinearGradient(SHEET.x, SHEET.y, SHEET.x, SHEET.y + SHEET.h);
  ice.addColorStop(0, '#eaf6ff'); ice.addColorStop(0.5, '#d7ecfb'); ice.addColorStop(1, '#c3e0f5');
  c.fillStyle = ice;
  roundRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 14, c); c.fill();
  c.save();
  roundRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 14, c); c.clip();
  c.drawImage(pebbleLayer, 0, 0);
  c.restore();
}

function drawSheet() {
  // Whole sheet (aurora, lights, rings, trail, paw) cached ~12x/s; stones,
  // cats and HUD still draw every frame so motion stays smooth.
  if (!sheetDyn || G.time - sheetDynT > 0.08) {
    if (!sheetDyn) { sheetDyn = document.createElement('canvas'); sheetDyn.width = W; sheetDyn.height = H; }
    const real = ctx;
    ctx = sheetDyn.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    drawSheetFull();
    ctx = real;
    sheetDynT = G.time;
  }
  ctx.drawImage(sheetDyn, 0, 0);
}

function drawSheetFull() {
  if (!sheetLayer) buildSheetLayer();
  ctx.drawImage(sheetLayer, 0, 0);
  // Arena backdrop aurora ribbons.
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    for (let x = 0; x <= W; x += 24) {
      const y = 46 + i * 26 + Math.sin(x / 260 + G.time * 0.35 + i * 1.7) * 20;
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(${90 + i * 30},255,${190 - i * 40},${0.13 - i * 0.03})`;
    ctx.lineWidth = 17 - i * 4; ctx.lineCap = 'round'; ctx.stroke();
  }
  // Festive arena string lights along the boards (Gemini cover direction:
  // warm holiday rink, not a bare practice sheet).
  const bulbCols = ['255,214,120', '255,150,195', '125,255,196', '150,215,255'];
  for (const edgeY of [SHEET.y - 15, SHEET.y + SHEET.h + 15]) {
    ctx.strokeStyle = 'rgba(30,20,12,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = SHEET.x - 6; x <= SHEET.x + SHEET.w + 6; x += 24) {
      const y = edgeY + Math.sin((x - SHEET.x) / 120) * 3;
      x === SHEET.x - 6 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (let i = 0, x = SHEET.x + 18; x < SHEET.x + SHEET.w; i++, x += 56) {
      const y = edgeY + Math.sin((x - SHEET.x) / 120) * 3 + 4;
      const tw = 0.75 + 0.25 * Math.sin(G.time * 3 + i * 1.3 + edgeY);
      const col = bulbCols[i % bulbCols.length];
      ctx.globalAlpha = tw;
      ctx.drawImage(haloSprite(col), x - 17, y - 17, 34, 34);
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(${col},1)`;
      ctx.beginPath(); ctx.arc(x, y, 3.6, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.arc(x - 1, y - 1, 1.3, 0, 7); ctx.fill();
    }
  }
  ctx.save();
  roundRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 14); ctx.clip();
  // Ice sheen: long diagonal reflections that drift with the aurora.
  for (let i = 0; i < 5; i++) {
    const sx = SHEET.x + ((i * 340 + G.time * 14) % (SHEET.w + 420)) - 210;
    const sheen = ctx.createLinearGradient(sx, SHEET.y, sx + 190, SHEET.y + SHEET.h);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, `rgba(190,240,255,${0.05 + i * 0.012})`);
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(sx, SHEET.y, 190, SHEET.h);
  }
  // Aurora reflected in the ice: green/violet ribbons drifting over the
  // sheet, with star sparkles — the sky is in the ice, not just above it.
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    for (let x = SHEET.x; x <= SHEET.x + SHEET.w; x += 26) {
      const y = SHEET.y + 78 + i * 138 + Math.sin(x / 300 + G.time * 0.45 + i * 2.1) * 34;
      x === SHEET.x ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = i % 2
      ? `rgba(190,130,255,${0.20 - i * 0.03})` : `rgba(70,255,175,${0.24 - i * 0.035})`;
    ctx.lineWidth = 52 - i * 8; ctx.lineCap = 'round'; ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${0.16 - i * 0.02})`;
    ctx.lineWidth = 11; ctx.stroke();
  }
  // Warm arena light pools reflected on the glossy ice.
  for (const [lx, ly] of [[SHEET.x + 300, SHEET.y + 60], [SHEET.x + SHEET.w - 300, SHEET.y + 60],
                          [HOUSE.x, HOUSE.y + HOUSE.r + 120]]) {
    const pool = ctx.createRadialGradient(lx, ly, 10, lx, ly, 330);
    pool.addColorStop(0, 'rgba(255,226,170,0.20)');
    pool.addColorStop(1, 'rgba(255,226,170,0)');
    ctx.fillStyle = pool;
    ctx.beginPath(); ctx.ellipse(lx, ly, 330, 150, 0, 0, 7); ctx.fill();
  }
  // Long mirror streaks: the sheet reads as polished, reflective ice.
  for (let i = 0; i < 7; i++) {
    const y = SHEET.y + 54 + i * 82 + Math.sin(G.time * 0.8 + i * 2.4) * 6;
    const streak = ctx.createLinearGradient(SHEET.x, y, SHEET.x + SHEET.w, y);
    streak.addColorStop(0, 'rgba(255,255,255,0)');
    streak.addColorStop(0.35 + 0.05 * Math.sin(G.time + i), 'rgba(255,255,255,0.13)');
    streak.addColorStop(0.62, 'rgba(190,240,255,0.05)');
    streak.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = streak;
    ctx.fillRect(SHEET.x, y, SHEET.w, 7);
  }
  for (let i = 0; i < 70; i++) {
    const sx = SHEET.x + ((i * 613) % SHEET.w), sy = SHEET.y + ((i * 389) % SHEET.h);
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(G.time * 1.6 + i * 1.7));
    ctx.fillStyle = `rgba(255,255,255,${0.35 * tw})`;
    ctx.beginPath(); ctx.arc(sx, sy, 1.7, 0, 7); ctx.fill();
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
  // Charged ice lane, cached to an offscreen layer refreshed ~8x/s:
  // hundreds of overlapping glow stamps per frame was the main lag.
  if (!trailLayer || G.time - trailLayerT > 0.12) {
    if (!trailLayer) { trailLayer = document.createElement('canvas'); trailLayer.width = W; trailLayer.height = H; }
    const g = trailLayer.getContext('2d');
    g.clearRect(0, 0, W, H);
    g.save();
    roundRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 14, g); g.clip();
    // Charged ice: aurora glow that pulses and lasts the whole end.
    for (const t of G.brushTrail) {
      const pulse = 0.72 + 0.28 * Math.sin(G.time * 3.2 + t.x * 0.012 + t.y * 0.02);
      const a = Math.min(1, t.life) * (t.charge || 0.5) * pulse;
      g.save();
      g.translate(t.x, t.y); g.rotate(t.angle);
      // Soft glow via a wide translucent ellipse — shadowBlur per stamp was
      // the single most expensive draw in the game.
      g.fillStyle = `rgba(80,255,180,${0.13 * a})`;
      g.beginPath(); g.ellipse(0, 0, 58, t.width * 1.15, 0, 0, 7); g.fill();
      g.fillStyle = `rgba(80,255,180,${0.30 * a})`;
      g.beginPath(); g.ellipse(0, 0, 44, t.width * 0.85, 0, 0, 7); g.fill();
      g.fillStyle = `rgba(120,220,255,${0.26 * a})`;
      g.beginPath(); g.ellipse(0, 0, 31, t.width / 2, 0, 0, 7); g.fill();
      g.fillStyle = `rgba(210,150,255,${0.16 * a})`;
      g.beginPath(); g.ellipse(0, 0, 22, t.width / 3, 0, 0, 7); g.fill();
      g.strokeStyle = `rgba(255,255,255,${0.4 * a})`;
      g.lineWidth = 2;
      for (let i = -1; i <= 1; i++) {
        g.beginPath(); g.moveTo(-26, i * t.width / 6); g.lineTo(26, i * t.width / 6); g.stroke();
      }
      // Direction chevrons racing down the charged lane (speed you can read
      // in a still screenshot).
      if (((t.x / 46) | 0) % 3 === 0) {
        const slide = ((G.time * 90 + t.x) % 46) - 23;
        g.strokeStyle = `rgba(255,255,255,${0.75 * a})`;
        g.lineWidth = 4; g.lineCap = 'round';
        g.beginPath();
        g.moveTo(slide - 9, -t.width * 0.32); g.lineTo(slide + 7, 0);
        g.lineTo(slide - 9, t.width * 0.32); g.stroke();
      }
      g.restore();
    }
    g.restore();
    trailLayerT = G.time;
  }
  ctx.drawImage(trailLayer, 0, 0);
  // Bobo's Cat Paw Lucky Stone pad: a big pink paw print on the ice.
  if (G.paw && G.screen === 'play') {
    const pulse = 1 + 0.06 * Math.sin(G.time * 4);
    ctx.save(); ctx.translate(G.paw.x, G.paw.y); ctx.scale(pulse, pulse);
    ctx.shadowColor = 'rgba(255,130,190,0.95)'; ctx.shadowBlur = G.paw.used ? 0 : 30;
    drawPawPrint(0, 0, 1.55, G.paw.used ? 'rgba(255,150,200,0.28)' : 'rgba(255,110,180,0.78)');
    ctx.shadowBlur = 0;
    ctx.strokeStyle = G.paw.used ? 'rgba(255,150,200,0.3)' : 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2.5; ctx.setLineDash([7, 6]);
    ctx.beginPath(); ctx.arc(0, 0, 56, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();
    if (!G.paw.used) {
      ctx.fillStyle = 'rgba(90,10,50,0.85)';
      roundRect(G.paw.x - 92, G.paw.y + 62, 184, 26, 8); ctx.fill();
      text('🐾 CAT PAW LUCKY STONE', G.paw.x, G.paw.y + 76, 14, '#ffd3e8', 'center', 800);
    }
  }
  ctx.restore();
}

function drawPawPrint(x, y, scale, color) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.fillStyle = color;
  ctx.beginPath(); ctx.ellipse(0, 9, 17, 13, 0, 0, 7); ctx.fill();      // main pad
  for (const [tx, ty, r] of [[-19, -8, 7], [-7, -15, 7.5], [7, -15, 7.5], [19, -8, 7]]) {
    ctx.beginPath(); ctx.ellipse(tx, ty, r, r * 1.25, 0, 0, 7); ctx.fill(); // toes
  }
  ctx.restore();
}

// Bobo the calico sweeper cat: cream body, orange + black patches, big eyes,
// pink bow at the neck, tail up, paws on her broom. Faces +x; `phase`
// animates the sweeping stroke and tail.
function drawCat(x, y, angle, scale, team, phase = 0, flip = false) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(flip ? -scale : scale, scale);
  const stroke = Math.sin(phase) * 0.22;
  // Shadow.
  ctx.fillStyle = 'rgba(20,50,80,0.28)';
  ctx.beginPath(); ctx.ellipse(2, 26, 44, 11, 0, 0, 7); ctx.fill();
  // Tail, curving up behind with a cream tip.
  ctx.strokeStyle = '#f3e3c8'; ctx.lineWidth = 11; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-38, 2);
  ctx.quadraticCurveTo(-66, -6 + Math.sin(phase * 0.7) * 7, -62, -38); ctx.stroke();
  ctx.strokeStyle = '#e8913a'; ctx.lineWidth = 11;
  ctx.beginPath(); ctx.moveTo(-64, -24); ctx.quadraticCurveTo(-63, -33, -62, -38); ctx.stroke();
  // Legs (back pair darker).
  ctx.fillStyle = '#e8d5b5';
  for (const [lx, ly] of [[-26, 16], [20, 17]]) {
    roundRect(lx - 6, ly - 4, 13, 22, 6); ctx.fill();
    ctx.fillStyle = '#fff7ea'; ctx.beginPath(); ctx.ellipse(lx + 2, ly + 19, 9, 5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#e8d5b5';
  }
  // Body.
  const bodyGrad = ctx.createRadialGradient(-6, -14, 6, 0, 0, 52);
  bodyGrad.addColorStop(0, '#fffaf0'); bodyGrad.addColorStop(1, '#f0dcba');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath(); ctx.ellipse(0, 0, 44, 27, 0, 0, 7); ctx.fill();
  // Calico patches.
  ctx.fillStyle = '#e8913a';
  ctx.beginPath(); ctx.ellipse(-22, -13, 19, 12, -0.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#3a3230';
  ctx.beginPath(); ctx.ellipse(14, -16, 15, 10, 0.4, 0, 7); ctx.fill();
  ctx.fillStyle = '#e8913a';
  ctx.beginPath(); ctx.ellipse(2, 15, 13, 8, 0.2, 0, 7); ctx.fill();
  // Cream winter vest with pink fluffy trim.
  ctx.fillStyle = 'rgba(255,246,230,0.92)';
  ctx.beginPath(); ctx.ellipse(-4, 3, 30, 21, 0, 0.15, Math.PI - 0.15); ctx.fill();
  ctx.strokeStyle = '#ffb7d5'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.ellipse(-4, 3, 30, 21, 0, 0.25, Math.PI - 0.25); ctx.stroke();
  // Front paws reaching to the broom, sweeping back and forth.
  ctx.save(); ctx.translate(34, 8); ctx.rotate(stroke);
  ctx.strokeStyle = '#fff7ea'; ctx.lineWidth = 10; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(30, 12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(28, 22); ctx.stroke();
  // Broom in her paws.
  ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(18, 2); ctx.lineTo(52, 34); ctx.stroke();
  ctx.fillStyle = TEAM[team].main;
  ctx.save(); ctx.translate(56, 38); ctx.rotate(0.75);
  roundRect(-8, -24, 16, 48, 5); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
  for (let i = -18; i <= 18; i += 6) {
    ctx.beginPath(); ctx.moveTo(-8, i); ctx.lineTo(8, i + 3); ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
  // Head.
  ctx.save(); ctx.translate(42, -20);
  // Ears with pink inners.
  for (const sgn of [-1, 1]) {
    ctx.fillStyle = sgn < 0 ? '#e8913a' : '#3a3230';
    ctx.beginPath();
    ctx.moveTo(sgn * 6 - 9, -14); ctx.lineTo(sgn * 15, -34); ctx.lineTo(sgn * 6 + 11, -16);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffb7d5';
    ctx.beginPath();
    ctx.moveTo(sgn * 7 - 4, -17); ctx.lineTo(sgn * 13, -28); ctx.lineTo(sgn * 7 + 6, -18);
    ctx.closePath(); ctx.fill();
  }
  const headGrad = ctx.createRadialGradient(-6, -8, 4, 0, 0, 27);
  headGrad.addColorStop(0, '#fffdf6'); headGrad.addColorStop(1, '#f3e3c8');
  ctx.fillStyle = headGrad;
  ctx.beginPath(); ctx.arc(0, 0, 25, 0, 7); ctx.fill();
  // Face patches: orange over one eye, black over the other ear side.
  ctx.fillStyle = 'rgba(232,145,58,0.9)';
  ctx.beginPath(); ctx.ellipse(-13, -13, 11, 8, -0.6, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(58,50,48,0.9)';
  ctx.beginPath(); ctx.ellipse(15, -14, 9, 7, 0.6, 0, 7); ctx.fill();
  // Big eyes with highlights.
  for (const ex of [-9, 10]) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(ex, -2, 6.4, 7.6, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#2b2118';
    ctx.beginPath(); ctx.ellipse(ex + 1.4, -2, 4.2, 5.6, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(ex + 2.6, -4.6, 1.7, 0, 7); ctx.fill();
  }
  // Pink nose, mouth, whiskers, blush.
  ctx.fillStyle = '#ff8fb8';
  ctx.beginPath(); ctx.ellipse(1, 6, 3.4, 2.5, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#a86a4a'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(-2.4, 8.4, 3.4, 0.2, Math.PI * 0.85); ctx.stroke();
  ctx.beginPath(); ctx.arc(4.4, 8.4, 3.4, Math.PI * 0.15, Math.PI * 0.8); ctx.stroke();
  ctx.strokeStyle = 'rgba(120,100,80,0.65)'; ctx.lineWidth = 1.4;
  for (const sgn of [-1, 1]) for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(sgn * 12, 4 + i * 3.4);
    ctx.lineTo(sgn * 30, 1 + i * 5);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,150,190,0.45)';
  ctx.beginPath(); ctx.ellipse(-16, 7, 5.5, 3.6, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(18, 7, 5.5, 3.6, 0, 0, 7); ctx.fill();
  ctx.restore();
  // Pink bow at the neck.
  ctx.save(); ctx.translate(30, 2);
  ctx.fillStyle = '#ff7fb0';
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(sgn * 15, -8); ctx.lineTo(sgn * 15, 8);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#ff5c9c';
  ctx.beginPath(); ctx.arc(0, 0, 4.6, 0, 7); ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawStone(s, ghost = false) {
  const team = TEAM[s.team];
  ctx.save();
  ctx.translate(s.x, s.y);
  if (ghost) ctx.globalAlpha = 0.85;
  // Soft contact shadow + faint reflection on the ice.
  ctx.fillStyle = 'rgba(20,50,80,0.30)';
  ctx.beginPath(); ctx.ellipse(5, 8, STONE_R * 1.04, STONE_R * 0.8, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.20)';
  ctx.beginPath(); ctx.ellipse(-3, STONE_R * 0.92, STONE_R * 0.8, 5, 0, 0, 7); ctx.fill();
  const body = ctx.createRadialGradient(-7, -8, 3, 0, 0, STONE_R + 2);
  body.addColorStop(0, '#f4f7fa'); body.addColorStop(0.55, '#b9c6d2'); body.addColorStop(1, '#71879a');
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(0, 0, STONE_R, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(40,65,90,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
  // Granite speckle.
  ctx.fillStyle = 'rgba(70,95,120,0.22)';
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
  ctx.fillStyle = team.main;
  ctx.beginPath(); ctx.arc(0, 0, 4.4, 0, 7); ctx.fill();
  ctx.restore();
  // Specular highlight, fixed to the arena light (not rotating).
  ctx.save(); ctx.translate(s.x, s.y);
  const spec = ctx.createRadialGradient(-8, -10, 1, -8, -10, 13);
  spec.addColorStop(0, 'rgba(255,255,255,0.85)');
  spec.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = spec;
  ctx.beginPath(); ctx.arc(-8, -10, 13, 0, 7); ctx.fill();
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

function chargeAt(x, y) {
  let charge = 0;
  for (const t of G.brushTrail) {
    if (Math.abs(x - t.x) > t.width || Math.abs(y - t.y) > t.width) continue;
    const dd = Math.hypot(x - t.x, y - t.y);
    if (dd < t.width) charge = Math.max(charge, (t.charge || 0.5) * (1 - dd / t.width) * Math.min(1, t.life));
  }
  return charge;
}
let forecastCache = { key: '', paths: {} };
function predictedPath(mode = 'plain') {
  const fkey = [G.aimAngle.toFixed(4), G.aimPower.toFixed(4), G.spin, G.iceIndex, G.brushTrail.length].join('|');
  if (forecastCache.key !== fkey) forecastCache = { key: fkey, paths: {} };
  if (forecastCache.paths[mode]) return forecastCache.paths[mode];
  // Simulate the throw (no collisions). Three forecasts:
  // plain = no sweeping on bare ice, sweep = hard sweeping throughout,
  // glow = no sweeping but riding the aurora-charged ice as it lies.
  const pts = [];
  let x = HACK.x, y = HACK.y;
  const speed = 240 + G.aimPower * 430;
  let vx = Math.cos(G.aimAngle) * speed, vy = Math.sin(G.aimAngle) * speed;
  const dt = 1 / 30;
  for (let i = 0; i < 340; i++) {
    const sp = Math.hypot(vx, vy);
    if (sp < 4) break;
    const charge = mode === 'glow' ? chargeAt(x, y) : 0;
    const curl = G.spin * 26 * Math.min(1, 190 / Math.max(sp, 60)) * (1 - 0.55 * charge);
    vx += (-vy / sp) * curl * dt; vy += (vx / sp) * curl * dt;
    let friction = mode === 'sweep'
      ? iceFriction() - (iceFriction() - SWEPT_FRICTION * G.ice.friction) * 0.85
      : iceFriction();
    friction *= (1 - 0.45 * charge * G.ice.charge);
    const ns = Math.max(0, sp - friction * dt);
    const k = ns / Math.hypot(vx, vy); vx *= k; vy *= k;
    x += vx * dt; y += vy * dt;
    if (i % 3 === 0) pts.push({ x, y });
    if (x > SHEET.x + SHEET.w) break;
  }
  forecastCache.paths[mode] = pts;
  return pts;
}
const FORECASTS = [
  { mode: 'plain', label: 'no sweep', color: '10,70,140' },
  { mode: 'sweep', label: 'hard sweep', color: '20,150,220' },
  { mode: 'glow', label: 'ride the glow', color: '20,190,110' },
];

function drawHud() {
  // Scoreboard bar.
  ctx.fillStyle = 'rgba(7,22,40,0.88)';
  roundRect(80, 24, 1440, 104, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(130,200,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
  text('AURORA STONES', 118, 52, 29, '#bfe6ff', 'left', 800);
  text(G.mode === 'practice' ? 'Practice ice'
    : G.mode === 'ai' ? `You (Red) vs ${AI_LEVELS[G.aiLevel].name} (Yellow)${G.demo ? ' · Demo' : ''}`
    : 'Two players, one sheet', 118, 84, 18, '#7fb2d9', 'left', 600);
  // Ice report: how much of the lane is aurora-charged.
  const cov = Math.round(chargedCoverage() * 100);
  text(`${G.ice.name} · ${cov}% charged${cov > 22 ? ' — ride the glow!' : ''}`, 118, 110, 16, cov > 0 ? '#7dffc4' : '#5f87a8', 'left', 700);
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
    if (G.hammer === t) text('🔨', x + 150, 58, 16, '#ffd76a', 'left', 800);
  }
  text(`END ${Math.min(G.end, G.totalEnds)} / ${G.totalEnds}`, 1405, 50, 27, '#ffffff', 'center', 800);
  const shot = scoreEnd();
  text(shot.team < 0 ? 'House empty' : `${TEAM[shot.team].name} lying ${shot.points}`,
    1405, 82, 19, shot.team < 0 ? '#7fb2d9' : TEAM[shot.team].light, 'center', 700);
  if (G.mode !== 'practice') {
    const wp = winChanceRed();
    text(`Win chance  Red ${wp}% · Yellow ${100 - wp}%`, 1405, 110, 16, '#8fc3e8', 'center', 700);
  }

  // Bottom bar: instructions / message / meters.
  ctx.fillStyle = 'rgba(7,22,40,0.88)';
  roundRect(80, 788, 1440, 88, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(130,200,255,0.4)'; ctx.lineWidth = 2; ctx.stroke();
  if (G.messageT > 0 && G.message) text(G.message, 800, 818, 24, '#eaf6ff', 'center', 700);
  else if (G.callResult) text(G.callResult, 800, 818, 21, '#7dffc4', 'center', 700);
  let hint = '';
  if (G.screen === 'play' && G.phase === 'aim') {
    hint = (G.mode === 'ai' && G.turn === 1) ? 'Yellow is lining up…'
      : `${coachTip()}  ·  Drag / Enter to throw`;
  } else if (G.phase === 'moving') {
    const saved = Math.round(G.sweepSavedPx * CM_PER_PX);
    hint = `SWEEP! Mouse strokes or Space — sweeping charges the ice${saved > 2 ? ` · sweep saved ~${saved}cm` : ''}`;
  }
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
    const drawPower = (Math.sqrt(2 * iceFriction() * (HOUSE.x - HACK.x)) - 240) / 430;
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
  // Shot-call selector strip (keys 1-5 or click), with success rates.
  if (G.screen === 'play') {
    text('CALL', 300, 774, 15, '#8fc3e8', 'right', 800);
    CALLS.forEach((c, i) => {
      const r = callButtonRect(i);
      const sel = G.call === i;
      ctx.fillStyle = sel ? 'rgba(55,214,122,0.85)' : 'rgba(7,22,40,0.82)';
      roundRect(r.x, r.y, r.w, r.h, 8); ctx.fill();
      ctx.strokeStyle = sel ? '#bfffd9' : 'rgba(130,200,255,0.45)'; ctx.lineWidth = sel ? 2.5 : 1.5; ctx.stroke();
      const st = G.callStats[i];
      const rate = st.att ? ` ${Math.round(st.hit / st.att * 100)}%` : '';
      text(`${c.key} ${c.name}${rate}`, r.x + r.w / 2, r.y + r.h / 2 + 1, 16,
        sel ? '#06281a' : '#cfe9ff', 'center', 800);
    });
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
    // Three-way forecast: no sweep / hard sweep / ride the glow.
    let pts = [];
    for (const f of FORECASTS) {
      const path = predictedPath(f.mode);
      if (f.mode === 'plain') pts = path;
      path.forEach((p, i) => {
        ctx.fillStyle = `rgba(${f.color},${0.9 - i / Math.max(1, path.length) * 0.45})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, f.mode === 'plain' ? 7 : 5.5, 0, 7); ctx.fill();
      });
      if (path.length) {
        const e = path[path.length - 1];
        ctx.strokeStyle = `rgba(${f.color},0.95)`; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(e.x, e.y, STONE_R * 0.72, 0, 7); ctx.stroke();
      }
    }
    // Forecast legend, top-left of the sheet.
    ctx.fillStyle = 'rgba(7,22,40,0.82)';
    roundRect(SHEET.x + 14, SHEET.y + 12, 196, 82, 10); ctx.fill();
    text('FORECAST', SHEET.x + 28, SHEET.y + 28, 13, '#8fc3e8', 'left', 800);
    FORECASTS.forEach((f, i) => {
      const ly = SHEET.y + 50 + i * 17;
      ctx.fillStyle = `rgb(${f.color})`;
      ctx.beginPath(); ctx.arc(SHEET.x + 34, ly, 5.5, 0, 7); ctx.fill();
      text(f.label, SHEET.x + 48, ly + 1, 14, '#eaf6ff', 'left', 700);
    });
    if (pts.length) {
      const end = pts[pts.length - 1];
      ctx.strokeStyle = TEAM[G.turn].main; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(end.x, end.y, STONE_R + 5, 0, 7); ctx.stroke();
      // Projected landing, measured from the button.
      const landCm = Math.round(dist(end, HOUSE) * CM_PER_PX);
      ctx.fillStyle = 'rgba(7,22,40,0.85)';
      roundRect(end.x - 74, end.y - STONE_R - 44, 148, 26, 8); ctx.fill();
      text(`lands ~${landCm}cm`, end.x, end.y - STONE_R - 30, 16, '#bfe6ff', 'center', 800);
    }
    // Called-shot target marker.
    if (!(G.mode === 'ai' && G.turn === 1)) {
      const t = callTarget();
      const pulse = 1 + 0.12 * Math.sin(G.time * 5);
      ctx.strokeStyle = '#37d67a'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(t.x, t.y, (STONE_R + 9) * pulse, 0, 7); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(t.x - 12, t.y); ctx.lineTo(t.x + 12, t.y);
      ctx.moveTo(t.x, t.y - 12); ctx.lineTo(t.x, t.y + 12);
      ctx.stroke();
      ctx.fillStyle = 'rgba(6,40,26,0.88)';
      const label = `${CALLS[G.call].name}: ${t.label}`;
      roundRect(t.x - 105, t.y + STONE_R + 14, 210, 28, 8); ctx.fill();
      text(label, t.x, t.y + STONE_R + 29, 16, '#7dffc4', 'center', 800);
    }
    drawStone({ x: HACK.x, y: HACK.y, team: G.turn, angle: G.time * 0.4 }, true);
    // Bobo waits at the hack, broom ready.
    drawCat(HACK.x - 92, HACK.y + 96, -0.35, 1.0, G.turn, G.time * 2.2);
    if (G.drag) {
      ctx.strokeStyle = 'rgba(20,90,160,0.8)'; ctx.lineWidth = 4; ctx.setLineDash([8, 7]);
      ctx.beginPath(); ctx.moveTo(HACK.x, HACK.y); ctx.lineTo(G.drag.now.x, G.drag.now.y); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Scoring glow: the house breathes aurora light at the measured finish.
  if (G.screen === 'endSummary' || G.screen === 'matchOver' || G.screen === 'puzzleDone') {
    const pulse = 0.5 + 0.5 * Math.sin(G.time * 3.4);
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = `rgba(125,255,196,${0.35 - i * 0.1 + pulse * 0.18})`;
      ctx.lineWidth = 5 - i;
      ctx.beginPath();
      ctx.arc(HOUSE.x, HOUSE.y, HOUSE.r + 14 + i * 17 + pulse * 7, 0, 7);
      ctx.stroke();
    }
  }
  // Delivery animation: an expanding ring where the stone left the hack.
  if (G.releaseT > 0) {
    const t = 1 - G.releaseT / 0.45;
    ctx.strokeStyle = `rgba(125,255,196,${0.75 * (1 - t)})`;
    ctx.lineWidth = 4 * (1 - t) + 1;
    ctx.beginPath(); ctx.arc(HACK.x, HACK.y, STONE_R + t * 88, 0, 7); ctx.stroke();
    ctx.strokeStyle = `rgba(120,220,255,${0.5 * (1 - t)})`;
    ctx.beginPath(); ctx.arc(HACK.x, HACK.y, STONE_R + t * 52, 0, 7); ctx.stroke();
  }

  for (const s of G.stones) if (s.live) drawStone(s);
  // Measured finish: cm lines from the button to the closest stones.
  if (G.showMeasure) {
    const closest = G.stones.filter(s => s.live && dist(s, HOUSE) <= HOUSE.r)
      .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE)).slice(0, 3);
    closest.forEach((s, i) => {
      ctx.strokeStyle = i === 0 ? '#37d67a' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = i === 0 ? 4 : 2.5; ctx.setLineDash([9, 6]);
      ctx.beginPath(); ctx.moveTo(HOUSE.x, HOUSE.y); ctx.lineTo(s.x, s.y); ctx.stroke();
      ctx.setLineDash([]);
      const mx = (HOUSE.x + s.x) / 2, my = (HOUSE.y + s.y) / 2 - 20;
      ctx.fillStyle = 'rgba(7,22,40,0.9)';
      roundRect(mx - 52, my - 15, 104, 30, 8); ctx.fill();
      text(`${TEAM[s.team].name} ${Math.round(dist(s, HOUSE) * CM_PER_PX)}cm`, mx, my + 1, 17,
        i === 0 ? '#7dffc4' : '#eaf6ff', 'center', 800);
    });
    drawCat(HOUSE.x - HOUSE.r - 128, HOUSE.y + HOUSE.r - 6, 0.25, 1.05, 0, G.time * 2.2);
  }

  // Sweepers beside a moving stone.
  if (G.phase === 'moving') {
    const s = G.stones[G.stones.length - 1];
    if (s && s.live && Math.hypot(s.vx, s.vy) > 25) {
      const a = Math.atan2(s.vy, s.vx);
      const speed = Math.hypot(s.vx, s.vy);
      // Speed streaks + ice spray behind the stone: motion that still
      // reads in the cover screenshot.
      ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(a);
      for (let i = 0; i < 9; i++) {
        const off = (i - 4) * 13, len = 60 + speed * 0.55 - Math.abs(i - 4) * 16;
        const grad = ctx.createLinearGradient(-STONE_R - len, off, -STONE_R, off);
        grad.addColorStop(0, 'rgba(140,255,210,0)');
        grad.addColorStop(1, `rgba(140,255,210,${0.5 - Math.abs(i - 4) * 0.07})`);
        ctx.strokeStyle = grad; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-STONE_R - len, off); ctx.lineTo(-STONE_R - 4, off); ctx.stroke();
      }
      for (let i = 0; i < 26; i++) {
        const px = -STONE_R - ((i * 53 + G.time * 260) % 150);
        const py = Math.sin(i * 12.9898) * 46;
        ctx.fillStyle = `rgba(255,255,255,${0.75 - Math.abs(px) / 240})`;
        ctx.beginPath(); ctx.arc(px, py, 1.4 + (i % 3), 0, 7); ctx.fill();
      }
      // Aurora reflection of the stone stretching on the glossy ice.
      const refl = ctx.createRadialGradient(0, STONE_R + 16, 2, 0, STONE_R + 16, 64);
      refl.addColorStop(0, 'rgba(125,255,196,0.40)');
      refl.addColorStop(1, 'rgba(125,255,196,0)');
      ctx.fillStyle = refl;
      ctx.beginPath(); ctx.ellipse(0, STONE_R + 18, 58, 20, 0, 0, 7); ctx.fill();
      ctx.restore();
      // Bobo the calico cat sweeps on both sides of the stone — big,
      // leaning into the stroke, the cover's foreground action.
      const bob = Math.sin(G.time * 13) * (4 + G.sweep * 9);
      drawCat(s.x + Math.cos(a) * 78 - Math.sin(a) * (76 + bob),
        s.y + Math.sin(a) * 78 + Math.cos(a) * (76 + bob), a + 0.62, 1.14, s.team, G.time * 13);
      drawCat(s.x + Math.cos(a) * 78 + Math.sin(a) * (76 - bob),
        s.y + Math.sin(a) * 78 - Math.cos(a) * (76 - bob), a - 0.62, 1.14, s.team, G.time * 13 + Math.PI);
    }
  }
  for (const p of G.particles) {
    ctx.fillStyle = `rgba(${p.color || '255,255,255'},${Math.min(0.9, p.life)})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
  }

  drawHud();

  if (G.screen === 'title') {
    ctx.fillStyle = 'rgba(5,16,32,0.66)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(8,26,48,0.95)';
    roundRect(330, 92, 940, 716, 28); ctx.fill();
    ctx.strokeStyle = 'rgba(125,255,196,0.55)'; ctx.lineWidth = 3; ctx.stroke();
    text('AURORA STONES', 800, 158, 62, '#bfe6ff', 'center', 800);
    drawCat(448, 150, 0.1, 0.82, 0, G.time * 2.4);
    drawCat(1156, 150, -0.1, 0.82, 1, G.time * 2.4 + 2, true);
    text('Sweep to charge the ice with aurora light —', 800, 212, 27, '#7dffc4', 'center', 700);
    text('charged ice lasts the end, and later stones ride the glow further and straighter.', 800, 248, 21, '#eaf6ff', 'center', 600);
    text('Call your shot:  1 Draw · 2 Guard · 3 Takeout · 4 Freeze · 5 Raise', 800, 292, 21, '#ffd76a', 'center', 700);
    text('🐾 Ride over Bobo\'s Cat Paw Lucky Stone pad for a full aurora charge!', 800, 326, 19, '#ffb7d5', 'center', 700);
    text('Drag back & release to throw · sweep with mouse strokes or Space · A/D spin · arrows fine-tune', 800, 360, 19, '#8fc3e8', 'center', 600);
    text('8 stones each per end · hammer to the team that did not score · P pause · M sound', 800, 392, 19, '#8fc3e8', 'center', 600);
    TITLE_MENU.forEach((item, i) => {
      const r = titleButtonRect(i);
      const isLevel = i === TITLE_MENU.length - 1;
      ctx.fillStyle = isLevel ? 'rgba(255,215,106,0.16)' : 'rgba(55,214,122,0.20)';
      roundRect(r.x, r.y, r.w, r.h, 12); ctx.fill();
      ctx.strokeStyle = isLevel ? 'rgba(255,215,106,0.6)' : 'rgba(125,255,196,0.55)';
      ctx.lineWidth = 2; ctx.stroke();
      text(item.label(), 800, r.y + r.h / 2 + 1, 22, '#eaf6ff', 'center', 700);
    });
    const ladderText = G.ladder.every(Boolean)
      ? '🏆 CHAMPION — Rookie ✓  Pro ✓  Champion ✓'
      : `Championship ladder:  Rookie ${G.ladder[0] ? '✓' : '·'}  Pro ${G.ladder[1] ? '✓' : '·'}  Champion ${G.ladder[2] ? '✓' : '·'}  — beat all three in 4-end matches`;
    text(ladderText, 800, 744, 18, G.ladder.every(Boolean) ? '#ffd76a' : '#8fc3e8', 'center', 800);
    text('Keys 1-4 choose mode · 7/8/9 opponent · H help · Enter starts', 800, 776, 17, '#5f87a8', 'center', 600);
  } else if (G.screen === 'endSummary') {
    const { team, points } = G.lastScored || { team: -1, points: 0 };
    const measuredLines = G.measured.length
      ? ['Measured finish — closest to the button:',
         ...G.measured.map((m, i) => `${i + 1}. ${TEAM[m.team].name}  ${m.cm}cm`)]
      : ['Measured finish: house empty'];
    drawOverlayPanel(`END ${G.end} COMPLETE`, [
      team < 0 ? 'Blank end — no score.' : `${TEAM[team].name} scores ${points} point${points === 1 ? '' : 's'}.`,
      ...measuredLines,
      `Red  ${G.score[0]}   —   ${G.score[1]}  Yellow   ·   Hammer: ${TEAM[G.hammer].name}`,
      '',
      'Click or press Enter for the next end',
    ], team < 0 ? '#bfe6ff' : TEAM[team].light);
    drawCat(478, 672, 0.08, 0.8, 0, G.time * 2.4);
    drawCat(1126, 672, -0.08, 0.8, 1, G.time * 2.4 + 2, true);
  } else if (G.screen === 'matchOver') {
    const w = G.score[0] === G.score[1] ? -1 : (G.score[0] > G.score[1] ? 0 : 1);
    const rows = G.endScores.map((s, i) => `End ${i + 1}:   Red ${s[0]}  ·  Yellow ${s[1]}`);
    const callLine = CALLS.map((c, i) => {
      const st = G.callStats[i];
      return st.att ? `${c.name} ${st.hit}/${st.att}` : null;
    }).filter(Boolean).join(' · ');
    const measuredLine = G.measured.length
      ? `Final measured finish: ${G.measured.map(m => `${TEAM[m.team].name} ${m.cm}cm`).join(' · ')}`
      : 'Final measured finish: house empty';
    drawOverlayPanel(w < 0 ? 'A TIED MATCH' : `${TEAM[w].name.toUpperCase()} WINS!`, [
      `Final score   Red  ${G.score[0]}  —  ${G.score[1]}  Yellow`,
      ...rows,
      measuredLine,
      callLine ? `Your calls: ${callLine}` : '',
      G.ladderNote || '',
      '',
      'Click for the title screen',
    ], w < 0 ? '#bfe6ff' : TEAM[w].light);
  }
  if (G.screen === 'puzzleDone' && G.puzzle >= 0) {
    const pz = PUZZLES[G.puzzle];
    drawOverlayPanel(pz.name.toUpperCase(), [
      G.puzzleResult,
      pz.goal,
      `Puzzle stars: ${G.puzzleStars.reduce((a, b) => a + b, 0)}/${PUZZLES.length * 3}`,
      '',
      'Click / Enter: next puzzle   ·   R: menu',
    ], '#7dffc4');
  }
  if (G.help) {
    drawOverlayPanel('HOW TO PLAY', [
      'Drag back & release (or Enter) to throw · A/D spin · arrows fine-tune',
      'Sweep: fast mouse strokes or hold Space — sweeping charges the ice',
      'Charged ice lasts the end: later stones ride the glow further, straighter',
      'Forecast dots: dark = no sweep · blue = hard sweep · green = ride the glow',
      'Call your shot 1-5: Draw · Guard · Takeout · Freeze · Raise',
      'Free guards protected for 4 stones · measured finish in cm',
      '🐾 Cat Paw Lucky Stone: first stone over the paw print gets a full charge',
      'Ice changes every end · I changes ice in practice',
      'P pause · M sound · R menu · H close help',
    ], '#7dffc4');
  }
  if (G.paused) drawOverlayPanel('PAUSED', ['Press P or click to resume', 'R returns to the title screen']);
}

// ---- staged scenes for screenshots (?shot=play|aim|house|end) ----
function stageShot(name) {
  G.shotMode = true;
  G.screen = 'play'; G.mode = 'ai'; G.end = 3; G.hammer = 0;
  G.score = [4, 3]; G.thrown = [5, 5]; G.turn = 0; G.phase = 'moving';
  G.messageT = 99; G.sweep = 0.9; G.auroraCharge = 0.85;
  G.iceIndex = 3; G.ice = ICE_CONDITIONS[3];
  G.callStats = [
    { att: 4, hit: 3 }, { att: 2, hit: 2 }, { att: 3, hit: 2 },
    { att: 1, hit: 1 }, { att: 2, hit: 1 },
  ];
  const place = (x, y, team, vx = 0, vy = 0) =>
    G.stones.push({ x, y, vx, vy, team, spin: 1, angle: x * 0.01, live: true });
  const glowLane = () => {
    for (let k = 0; k < 54; k++) {
      const t = k / 53;
      G.brushTrail.push({
        x: HACK.x + 165 + t * (HOUSE.x - HACK.x - 190),
        y: HOUSE.y + 108 - t * 108 + Math.sin(t * 5.2) * 15,
        life: 1, width: 62, angle: -0.1, charge: 1,
      });
    }
    for (let i = 0; i < 42; i++) {
      G.particles.push({
        x: 620 + ((i * 173) % 560), y: HOUSE.y + 30 + ((i * 97) % 170) - 70,
        vx: 0, vy: 0, life: 0.95, r: 1.6 + (i % 4) * 0.7,
        color: i % 3 ? '125,255,196' : '255,150,200',
      });
    }
  };
  // A busy house: guards, stones in the rings.
  place(HOUSE.x - 265, HOUSE.y - 88, 1);
  place(HOUSE.x - 225, HOUSE.y + 96, 0);
  place(HOUSE.x - 58, HOUSE.y + 42, 0);
  place(HOUSE.x + 66, HOUSE.y - 74, 1);
  place(HOUSE.x + 30, HOUSE.y + 96, 1);
  place(HOUSE.x - 112, HOUSE.y - 58, 0);
  place(HOUSE.x + 118, HOUSE.y + 38, 0);
  G.paw = { x: 735, y: HOUSE.y - 168, used: false };
  if (name === 'aim') {
    // Aiming frame: three-way forecast, CALL strip, coach line, paw pad.
    G.phase = 'aim'; G.turn = 0; G.call = 0;
    G.aimAngle = -0.035; G.aimPower = 0.465; G.spin = 1;
    G.message = 'Aurora Storm — ride the glow!';
    G.callResult = '✓ Freeze made — 18cm from their shot stone · sweep saved ~64cm';
    glowLane();
    return;
  }
  if (name === 'house') {
    // Measured finish: cm lines to the closest stones, Bobo inspecting.
    G.phase = 'settle'; G.turn = 0; G.call = 3;
    G.showMeasure = true;
    G.paw = { x: 735, y: HOUSE.y - 168, used: true };
    G.message = 'Measured finish — Red lying 1, 76cm from the button!';
    G.callResult = '';
    glowLane();
    return;
  }
  if (name === 'end') {
    G.screen = 'endSummary'; G.phase = 'aim'; G.hammer = 1;
    G.lastScored = { team: 0, points: 2 };
    G.score = [6, 3]; G.thrown = [8, 8];
    G.measured = measuredFinish();
    G.paw = { x: 735, y: HOUSE.y - 168, used: true };
    place(HOUSE.x - 18, HOUSE.y + 14, 0);
    G.measured = measuredFinish();
    G.message = 'Red scores 2. Hammer passes to Yellow.';
    glowLane();
    return;
  }
  // play (cover): Bobo sweeping a stone down the glowing lane to the house.
  G.phase = 'moving'; G.turn = 0; G.call = 0;
  G.message = 'Bobo sweeps! Aurora charge carries it to the button!';
  glowLane();
  place(905, HOUSE.y + 18, 0, 265, -18);
}
const shot = new URLSearchParams(location.search).get('shot');
if (shot) stageShot(shot);

requestAnimationFrame(update);

