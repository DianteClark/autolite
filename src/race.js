// Autolite race prototype: one race on a generated public-road course. The cars drive
// themselves; the player decides when to try an overtake, and when to use nitro and risk.
import * as THREE from 'three';
import { setSeed, rng } from './lib/rng.js?v=20261205-003259';
import { CAR_W, CLASSES, loadModel } from './lib/models.js?v=20261205-003259';
import { STEP } from './lib/courses.js?v=20261205-003259';
import { buildWorld, disposeGroup } from './lib/world.js?v=20261205-003259';
import { IsoView } from './lib/view.js?v=20261205-003259';

const $ = (id) => document.getElementById(id);
const BUILD = new URL(import.meta.url).searchParams.get('v') || 'dev'; // set by tools/stamp.py
const params = new URLSearchParams(location.search);
setSeed(Number(params.get('seed')) || (Date.now() % 100000));

// ---------- tuning ----------
const FIELD = 10;            // racers including the player
const LAPS = { s: 3, m: 2, l: 1, xl: 1 };
// Lanes are -1 (one edge), 0 (middle), 1 (other edge). A car's sideways position is its lane
// times the room the road leaves at that point, so everyone squeezes into one file where the
// road narrows and spreads out where it widens. Two cars fit side by side from about 2 cars wide.
const LANES = [-1, 0, 1];
const LANE_MAX = 1.1; // metres from the centre line at most
const TIMESCALE = Number(params.get('speed')) || 1; // ?speed=4 runs the simulation faster, for testing
const FOLLOW_GAP = 3.2;      // metres, centre to centre, where a car starts backing off
const MIN_GAP = 2.5;         // metres, centre to centre: cars never get closer than this
const NAMES = ['Violet', 'Brick', 'Ghost', 'Kiwi', 'Nova', 'Rook', 'Juno', 'Blaze', 'Moss', 'Pike', 'Zed', 'Lumen', 'Ash', 'Coral'];
const PLAYER = { name: 'You', rc: 6, ctl: 6, nrv: 5, eng: 6, grip: 6, arm: 5, model: ['car', 'race'] };

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const app = $('app');
const appW = () => app.clientWidth, appH = () => app.clientHeight;
renderer.setSize(appW(), appH());
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
app.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc9e8);
scene.add(new THREE.HemisphereLight(0xffffff, 0x5a8a50, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: 0x5aa454 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);
const view = new IsoView();

// Rings under the player's car and under the rival being targeted.
function ring(color) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.material.depthWrite = false;
  scene.add(m); return m;
}
const playerRing = ring(0xf5c542), targetRing = ring(0xe5484d);
targetRing.visible = false;

// ---------- course ----------
let world = null, path = null, curveSpeed = null, laps = 2;
async function buildCourse(type, size) {
  if (world) { scene.remove(world.group); disposeGroup(world.group); }
  world = await buildWorld({ type, size, scenery: 220 });
  path = world.path;
  scene.add(world.group);
  ground.material.color.set(world.ground.color); ground.position.y = world.ground.y;
  view.chooseYaw(world.framePts);
  view.frame(world.framePts, path.y);
  const b = view.bounds, r = Math.max(...world.framePts.map(([x, z]) => Math.hypot(x - b.cx, z - b.cz))) + 10;
  sun.position.set(b.cx + 40, 80, b.cz + 25); sun.target.position.set(b.cx, 0, b.cz);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 300 });
  sun.shadow.camera.updateProjectionMatrix();
  laps = LAPS[size];
  // how sharp the road is at each sample: 1 / radius, measured over 4 m
  const curv = new Float32Array(path.n);
  for (let i = 0; i < path.n; i++) {
    let dh = path.ph[(i + 8) % path.n] - path.ph[(i - 8 + path.n) % path.n];
    dh = Math.atan2(Math.sin(dh), Math.cos(dh)); curv[i] = Math.abs(dh) / 4;
  }
  curveSpeed = curv;
}
const idxAt = (d) => ((Math.floor(d / STEP) % path.n) + path.n) % path.n;
const isStraight = (d) => { for (let k = 0; k < 40; k += 4) if (curveSpeed[idxAt(d + k * STEP * 4)] > 0.03) return false; return true; };
const freeHalf = (d) => Math.max(0, Math.min(path.pw[idxAt(d)], path.pw[idxAt(d + 4)]) / 2 - CAR_W / 2);
const laneLat = (lane, d) => lane * Math.min(LANE_MAX, freeHalf(d));
const SIDE = CAR_W * 0.9; // closer than this sideways and two cars are in each other's way

// ---------- racers ----------
let racers = [], player = null;
const statRoll = () => 3 + Math.floor(rng() * 5);
async function buildField(cls) {
  for (const r of racers) scene.remove(r.mesh);
  const pool = CLASSES[cls];
  const names = [...NAMES].sort(() => rng() - 0.5);
  racers = []; player = null;
  const field = [];
  for (let k = 0; k < FIELD; k++) {
    const isPlayer = k === FIELD - 4; // start near the back so there is work to do
    const st = isPlayer ? PLAYER : { name: names[k], rc: statRoll(), ctl: statRoll(), nrv: statRoll(), eng: statRoll(), grip: statRoll(), arm: statRoll(), model: pool[Math.floor(rng() * pool.length)] };
    const model = await loadModel(...(isPlayer && cls !== 'sport' ? pool[0] : st.model));
    const mesh = new THREE.Mesh(model.geo, model.mat);
    mesh.castShadow = true; mesh.scale.setScalar(CAR_W / model.width);
    scene.add(mesh);
    field.push({
      ...st, isPlayer, mesh,
      d: 0, lap: 0, lane: 0, lat: 0, target: 0, v: 0,
      damage: 0, fuel: 100, nitro: isPlayer ? 2 : 1, nitroT: 0, risk: isPlayer ? 1 : 0, riskOn: false,
      burstT: 0, defensive: new Map(), heldT: 0, lastTry: -10, finished: false, place: 0, time: 0,
    });
  }
  racers = field; // assigned only when complete: the render loop reads it every frame
  player = racers.find((r) => r.isPlayer);
  // grid: rows of two, 5 m apart, behind the start line
  racers.forEach((r, k) => {
    r.d = path.length - 6 - Math.floor(k / 2) * 5; r.lap = -1;
    r.lane = r.target = k % 2 ? 1 : -1; r.lat = laneLat(r.lane, r.d);
  });
  separate();
}

// Top speed, cornering grip and acceleration from stats (m/s).
const topSpeed = (r) => (11 + r.eng * 0.9) * (r.nitroT > 0 ? 1.3 : 1) * (r.fuel <= 0 ? 0.5 : 1) * (1 - r.damage / 400);
const cornerGrip = (r) => 4.5 + r.grip * 0.6 + r.ctl * 0.3; // lateral m/s²
function targetSpeed(r) {
  let v = topSpeed(r);
  for (let k = 0; k <= 20; k++) { // look 20 m ahead for bends
    const c = curveSpeed[idxAt(r.d + k)];
    if (c > 1e-3) v = Math.min(v, Math.sqrt(cornerGrip(r) / c) + k * 0.6);
  }
  return v + (r.burstT > 0 ? 2.5 : 0);
}

// Overtake chance (docs/DESIGN.md): 50%, +5 per Racecraft point, +3 per Engine point on a
// straight or Grip and Control points in a bend, traffic and damage modifiers, clamped 10–90.
function overtakeChance(a, b) {
  let p = 50 + 5 * (a.rc - b.rc);
  if (isStraight(a.d)) p += 3 * (a.eng - b.eng); else p += 3 * (a.grip - b.grip) + 3 * (a.ctl - b.ctl);
  const traffic = racers.filter((c) => c !== a && c !== b && Math.abs(gap(a, c)) < 6).length;
  p -= traffic >= 2 ? 10 : 0;
  if (b.damage >= 30) p += 10;
  if ((a.defensive.get(b) || 0) > clock) p -= 10;
  if (a.riskOn) p += 20 + a.nrv;
  return Math.max(10, Math.min(90, Math.round(p)));
}
// Distance from a to b along the road (positive: b is ahead).
function gap(a, b) {
  const L = path.length; let g = (b.lap * L + b.d) - (a.lap * L + a.d);
  return g;
}
// The car directly ahead of r in its lane, if close.
function carAhead(r, within = FOLLOW_GAP + 1.5) {
  let best = null, bg = within;
  for (const o of racers) if (o !== r && !o.finished) {
    const g = gap(r, o);
    if (g > 0 && g < bg && Math.abs(o.lat - r.lat) < SIDE) { best = o; bg = g; }
  }
  return best;
}
// A neighbouring lane with room to pull out, or null.
function freeLane(r) {
  const ahead = carAhead(r, 8);
  const opts = LANES.filter((l) => l !== r.target).sort((a, b) => Math.abs(a - r.target) - Math.abs(b - r.target) || rng() - 0.5);
  for (const l of opts) {
    const lat = laneLat(l, r.d + 4);
    if (ahead && Math.abs(lat - ahead.lat) < SIDE) continue; // not enough road to get alongside
    if (!racers.some((o) => o !== r && o !== ahead && Math.abs(o.lat - lat) < SIDE && gap(r, o) > -2.5 && gap(r, o) < 3.5)) return l;
  }
  return null;
}
function attemptOvertake(a, b) {
  const lane = freeLane(a);
  if (lane === null) return 'blocked';
  const chance = overtakeChance(a, b);
  a.riskOn = false; a.lastTry = clock;
  if (rng() * 100 < chance) {
    a.target = lane; a.burstT = 2.2;
    event(a, b, true, chance);
    return 'ok';
  }
  a.v *= 0.72; a.damage = Math.min(100, a.damage + Math.max(2, 10 - a.arm));
  a.defensive.set(b, clock + 8);
  event(a, b, false, chance);
  return 'fail';
}

// ---------- race state ----------
let clock = 0, phase = 'menu', countdown = -2, finishOrder = [];
let target = null; // rival the overtake button points at
function event(a, b, ok, chance) {
  if (a.isPlayer || b.isPlayer) {
    toast(a.isPlayer ? (ok ? `Passed ${b.name}! (${chance}%)` : `Blocked by ${b.name} (${chance}%)`) : (ok ? `${a.name} got past you` : `You held off ${a.name}`), ok === a.isPlayer ? 'good' : 'bad');
    keyMoment(a, 2.6);
  } else if (Math.abs(gap(player, a)) < 25) keyMoment(a, 2.0);
}

function step(dt) {
  clock += dt;
  const L = path.length;
  for (const r of racers) {
    if (r.finished) { r.v = Math.max(0, r.v - 6 * dt); }
    else {
      let vt = targetSpeed(r);
      const ahead = carAhead(r);
      if (ahead) {
        const g = gap(r, ahead);
        if (g < FOLLOW_GAP) vt = Math.min(vt, ahead.v - (FOLLOW_GAP - g) * 2);
        r.heldT += dt;
        // rivals decide for themselves; the player uses the button
        if (!r.isPlayer && r.heldT > 0.9 + (10 - r.nrv) * 0.08 && clock - r.lastTry > 1.6) attemptOvertake(r, ahead);
      } else r.heldT = 0;
      if (!r.isPlayer && r.nitro > 0 && isStraight(r.d) && r.place > 3 && rng() < dt * 0.05) { r.nitro--; r.nitroT = 2.5; }
      const acc = vt > r.v ? 4 + r.eng * 0.35 : -14;
      r.v = Math.max(0, r.v + Math.sign(vt - r.v) * Math.min(Math.abs(vt - r.v), Math.abs(acc) * dt));
      r.fuel = Math.max(0, r.fuel - r.v * dt / (laps * L) * (45 + (10 - r.eng) * 2)); // a race uses about half a tank
    }
    r.nitroT -= dt; r.burstT -= dt;
    r.d += r.v * dt;
    if (r.d >= L) { r.d -= L; r.lap++; if (r.lap >= laps && !r.finished) finish(r); }
    // lanes: ease toward the target lane; its position shrinks toward the middle as the road narrows
    r.lane += Math.sign(r.target - r.lane) * Math.min(Math.abs(r.target - r.lane), 2.0 * dt);
    const want = laneLat(r.lane, r.d);
    r.lat += Math.sign(want - r.lat) * Math.min(Math.abs(want - r.lat), 3 * dt);
    if (r.damage >= 100 && !r.finished) { r.finished = true; r.dnf = true; if (r.isPlayer) endRace(); }
  }
  separate();
  // places
  const order = racers.filter((r) => !r.dnf).sort((a, b) => (b.finished - a.finished) || (a.finished ? a.place - b.place : (b.lap * L + b.d) - (a.lap * L + a.d)));
  order.forEach((r, k) => { if (!r.finished) r.place = k + 1; });
}
// Cars never drive through each other: front to back, anyone too close behind a car in the
// same part of the road is put back to MIN_GAP and matched to its speed.
function separate() {
  const L = path.length, prog = (r) => r.lap * L + r.d;
  const order = [...racers].sort((a, b) => prog(b) - prog(a));
  for (let k = 1; k < order.length; k++) {
    const r = order[k];
    for (let j = k - 1; j >= 0; j--) {
      const o = order[j], g = prog(o) - prog(r);
      if (g >= MIN_GAP) break;
      if (Math.abs(o.lat - r.lat) < SIDE) {
        const p = prog(o) - MIN_GAP;
        r.lap = Math.floor(p / L); r.d = p - r.lap * L; r.v = Math.min(r.v, o.v);
        break;
      }
    }
  }
}
function finish(r) {
  r.finished = true; r.time = clock; finishOrder.push(r); r.place = finishOrder.length;
  if (r.isPlayer) setTimeout(endRace, 1500);
}
function placeRacer(r) {
  const i = idxAt(r.d), h = path.ph[i];
  r.mesh.position.set(path.px[i] + r.lat * Math.cos(h), path.y, path.pz[i] - r.lat * Math.sin(h));
  r.mesh.rotation.y = h - (laneLat(r.lane, r.d) - r.lat) * 0.3;
}

// ---------- camera ----------
// Locked views cycle with the camera button; dragging or pinching switches to free look.
const CAM_MODES = ['follow', 'race', 'track'];
const CAM_LABEL = { follow: 'Follow', race: 'Race', track: 'Track', free: 'Free' };
let camMode = 'follow', moment = null;
const followZoom = () => Math.max(1, view.bounds.w / 22); // about 22 m across the screen
function keyMoment(r, secs) { moment = { r, until: clock + secs }; }
function updateCamera(dt) {
  if (camMode === 'free') { view.update(dt); return; }
  let focus = null, zoom = 1;
  if (camMode === 'follow') { focus = player; zoom = followZoom(); }
  else if (camMode === 'race') {
    if (moment && clock < moment.until) { focus = moment.r; zoom = followZoom() * 0.9; }
    else zoom = 1;
  }
  if (focus) { view.tx = focus.mesh.position.x; view.tz = focus.mesh.position.z; }
  else { view.tx = view.bounds.cx; view.tz = view.bounds.cz; }
  view.tzoom = zoom;
  view.update(dt);
}
$('cam').addEventListener('pointerdown', (e) => { e.preventDefault(); cycleCamera(); });
function cycleCamera() {
  camMode = camMode === 'free' ? 'follow' : CAM_MODES[(CAM_MODES.indexOf(camMode) + 1) % CAM_MODES.length];
  $('cam').textContent = CAM_LABEL[camMode];
}
// free look: one finger pans, two fingers pinch to zoom
const touches = new Map();
let pinch = null;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => { touches.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', (e) => { touches.delete(e.pointerId); pinch = null; });
canvas.addEventListener('pointercancel', (e) => { touches.delete(e.pointerId); pinch = null; });
canvas.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId); if (!t) return;
  const dx = e.clientX - t.x, dy = e.clientY - t.y;
  t.x = e.clientX; t.y = e.clientY; t.moved += Math.abs(dx) + Math.abs(dy);
  if (t.moved < 10 && touches.size === 1) return; // a tap with a shaky finger is not a drag
  enterFree();
  if (touches.size === 1) {
    // move the focus opposite to the finger, in ground coordinates
    const wpp = (view.camera.right - view.camera.left) / appW();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), view.dir).normalize();
    const fwd = new THREE.Vector3(-view.dir.x, 0, -view.dir.z).normalize();
    const k = wpp / Math.sin(0.66); // screen y covers more ground at this angle
    view.tx -= right.x * dx * wpp - fwd.x * dy * k; view.tz -= right.z * dx * wpp - fwd.z * dy * k;
    view.fx = view.tx; view.fz = view.tz;
  } else if (touches.size === 2) {
    const [a, b] = [...touches.values()], dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) { view.tzoom = Math.max(0.6, Math.min(12, view.tzoom * dist / pinch)); view.zoom = view.tzoom; }
    pinch = dist;
  }
});
canvas.addEventListener('wheel', (e) => { enterFree(); view.tzoom = Math.max(0.6, Math.min(12, view.tzoom * Math.exp(-e.deltaY * 0.002))); e.preventDefault(); }, { passive: false });
function enterFree() { if (camMode !== 'free') { camMode = 'free'; $('cam').textContent = CAM_LABEL.free; } }

// ---------- HUD ----------
let toastTimer = 0;
function toast(text, kind) { const t = $('toast'); t.textContent = text; t.className = 'show ' + kind; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ''), 1800); }
const shown = new Map();
function setText(id, text) { if (shown.get(id) !== text) { shown.set(id, text); $(id).textContent = text; } }
function setOff(id, off) { const k = id + ':off'; if (shown.get(k) !== off) { shown.set(k, off); $(id).classList.toggle('off', off); } }
function setStyle(id, prop, val) { const k = id + ':' + prop; if (shown.get(k) !== val) { shown.set(k, val); $(id).style[prop] = val; } }
function hud() {
  setText('pos', `P${player.place}`);
  setText('field', ` / ${racers.filter((r) => !r.dnf).length}`);
  setText('lap', `Lap ${Math.min(laps, Math.max(1, player.lap + 1))} / ${laps}`);
  setStyle('progress', 'width', `${Math.max(0, Math.min(100, ((player.lap + player.d / path.length) / laps) * 100)).toFixed(1)}%`);
  setText('fuelv', `${Math.round(player.fuel)}%`); setStyle('fuelbar', 'width', `${Math.round(player.fuel)}%`);
  setText('dmgv', `${Math.round(player.damage)}%`); setStyle('dmgbar', 'width', `${Math.round(player.damage)}%`);
  setText('nitro-n', `×${player.nitro}`); setOff('nitro', player.nitro <= 0 || phase !== 'race');
  setText('risk-n', `×${player.risk}`); setOff('risk', (player.risk <= 0 && !player.riskOn) || phase !== 'race');
  $('risk').classList.toggle('on', player.riskOn);
  // overtake button: the car ahead, the odds, and whether there is room
  target = phase === 'race' ? carAhead(player, 7) : null;
  if (!target) { setOff('overtake', true); setText('ot-odds', ''); setText('ot-sub', 'No one close ahead'); }
  else {
    const room = freeLane(player) !== null;
    setOff('overtake', !room || clock - player.lastTry < 1.2);
    setText('ot-odds', `${overtakeChance(player, target)}%`);
    setText('ot-sub', room ? `vs ${target.name} · ${isStraight(player.d) ? 'straight' : 'bend'}` : `vs ${target.name} · no room here`);
  }
  targetRing.visible = !!target;
}
// Buttons act on pointerdown: immediate, and not lost if the button changes during the tap.
function onTap(id, fn) { $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); fn(e); }); }
onTap('overtake', () => {
  if (phase !== 'race') return;
  if (!target) return toast('No one close ahead', 'bad');
  if (clock - player.lastTry < 1.2) return;
  if (attemptOvertake(player, target) === 'blocked') toast('No room to pass here', 'bad');
});
onTap('nitro', () => { if (phase === 'race' && player.nitro > 0) { player.nitro--; player.nitroT = 2.5; toast('Nitro!', 'good'); } });
onTap('risk', () => { if (phase !== 'race' || player.riskOn) return; if (player.risk > 0) { player.risk--; player.riskOn = true; toast('Risk ready: +20% on your next overtake', 'good'); } });

// ---------- flow ----------
async function newRace() {
  phase = 'loading';
  $('menu').classList.add('hidden'); $('results').classList.add('hidden');
  $('loading').classList.remove('hidden');
  await buildCourse($('course').value, $('size').value);
  await buildField($('class').value);
  clock = 0; finishOrder = []; moment = null;
  racers.forEach(placeRacer);
  camMode = 'follow'; $('cam').textContent = CAM_LABEL.follow;
  view.tx = player.mesh.position.x; view.tz = player.mesh.position.z; view.tzoom = followZoom(); view.jump();
  $('loading').classList.add('hidden'); $('hud').classList.remove('hidden'); $('controls').classList.remove('hidden');
  measure();
  phase = 'countdown'; countdown = 3.5;
}
function endRace() {
  if (phase === 'done') return;
  phase = 'done';
  const rows = [...finishOrder];
  const rest = racers.filter((r) => !finishOrder.includes(r)).sort((a, b) => (a.dnf - b.dnf) || (gap(b, a)));
  for (const r of rest) rows.push(r);
  const cash = [300, 220, 160, 120, 90, 70, 50, 40, 30, 20];
  const pi = rows.indexOf(player);
  $('result-title').textContent = player.dnf ? 'Wrecked!' : `You finished P${pi + 1}`;
  $('result-cash').textContent = player.dnf ? 'No prize money' : `+$${cash[pi] || 0}`;
  $('result-list').innerHTML = rows.map((r, k) => `<li class="${r.isPlayer ? 'me' : ''}"><span>${k + 1}</span>${r.name}${r.dnf ? ' · DNF' : ''}</li>`).join('');
  $('results').classList.remove('hidden');
  $('controls').classList.add('hidden');
  measure();
}
$('start').onclick = newRace;
$('again').onclick = () => { $('results').classList.add('hidden'); $('menu').classList.remove('hidden'); phase = 'menu'; };

function measure() {
  const top = app.getBoundingClientRect().top;
  view.width = appW(); view.height = appH();
  view.top = $('hud').classList.contains('hidden') ? 0 : $('hud').getBoundingClientRect().bottom - top;
  view.bottom = $('controls').classList.contains('hidden') ? 0 : appH() - ($('controls').getBoundingClientRect().top - top);
}
addEventListener('resize', () => { renderer.setSize(appW(), appH()); measure(); });

// ---------- loop ----------
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000) * TIMESCALE; last = now;
  if (path && player) {
    if (countdown > -1) {
      countdown -= dt;
      $('count').textContent = countdown > 0.5 ? Math.ceil(countdown - 0.5) : 'GO!';
      $('count').classList.toggle('hidden', countdown < -0.6);
      if (countdown <= 0 && phase === 'countdown') phase = 'race';
    }
    if (phase === 'race' || phase === 'done') step(dt);
    racers.forEach(placeRacer);
    playerRing.position.set(player.mesh.position.x, path.y + 0.03, player.mesh.position.z);
    if (target) targetRing.position.set(target.mesh.position.x, path.y + 0.03, target.mesh.position.z);
    if (phase !== 'menu') hud();
    updateCamera(dt);
  } else if (path) view.update(dt);
  renderer.render(scene, view.camera);
  requestAnimationFrame(loop);
}
$('build').textContent = 'Build ' + BUILD;
measure();
// a course behind the menu, so the first screen is not empty
await buildCourse('mountain', 'm');
view.tx = view.bounds.cx; view.tz = view.bounds.cz; view.jump();
requestAnimationFrame(loop);
// for debugging from the browser console
window.autolite = { carAhead, freeLane, freeHalf, get player() { return player; }, get racers() { return racers; }, get path() { return path; }, get phase() { return phase; }, get clock() { return clock; } };
