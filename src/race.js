// Autolite race prototype: one race on a generated public-road course. The cars drive
// themselves (src/game/sim.js); the player decides when to try an overtake, and when to use
// nitro and risk. This file draws the race and runs the screens: garage, HUD, cut-ins, camera.
import * as THREE from 'three';
import { setSeed, rng } from './lib/rng.js?v=20261205-032935';
import { CAR_W, CLASSES } from './lib/models.js?v=20261205-032935';
import { STEP } from './lib/courses.js?v=20261205-032935';
import { buildWorld, disposeGroup } from './lib/world.js?v=20261205-032935';
import { IsoView } from './lib/view.js?v=20261205-032935';
import { createRace, RETRY_TIME, SKILLS } from './game/sim.js?v=20261205-032935';
import { makeCar } from './game/style.js?v=20261205-032935';
import { createFx } from './game/fx.js?v=20261205-032935';
import * as G from './game/profile.js?v=20261205-032935';
import * as S from './game/saves.js?v=20261205-032935';
import * as SN from './game/season.js?v=20261205-032935';
import { createAudio } from './game/audio.js?v=20261205-032935';

const $ = (id) => document.getElementById(id);
const BUILD = new URL(import.meta.url).searchParams.get('v') || 'dev'; // set by tools/stamp.py
const params = new URLSearchParams(location.search);
const TIMESCALE = Number(params.get('speed')) || 1; // ?speed=4 runs the race faster, for testing
let seed = Number(params.get('seed')) || (Date.now() % 100000);

const FIELD = 10; // racers including the player
const LAPS = { s: 3, m: 2, l: 1, xl: 1 };
const NAMES = ['Violet', 'Brick', 'Ghost', 'Kiwi', 'Nova', 'Rook', 'Juno', 'Blaze', 'Moss', 'Pike', 'Zed', 'Lumen', 'Ash', 'Coral'];
// What the rival cars are: drive layout and weight for each model in the Sport class.
const RIVAL_CARS = { 'race': ['rwd', 900], 'race-future': ['awd', 1000], 'sedan-sports': ['rwd', 1350], 'hatchback-sports': ['fwd', 1050] };
let profile = G.loadProfile(); // null until a profile exists
const settings = S.loadSettings();
const audio = createAudio();
audio.setVolumes(settings);
// ---------- scene ----------
const app = $('app');
const appW = () => app.clientWidth, appH = () => app.clientHeight;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(appW(), appH());
renderer.shadowMap.enabled = settings.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.domElement.className = 'world';
app.prepend(renderer.domElement);
const scene = new THREE.Scene();
const hemi = new THREE.HemisphereLight(0xffffff, 0x5a8a50, 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.0);
sun.castShadow = settings.shadows;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
// grass or sea, always a little below the road so the two never share a plane
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: 0x5aa454 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);
const view = new IsoView();
const fx = createFx(scene);

// Weather: lighting and sky. Rain also slows everyone in the simulation; night brings headlights.
const WEATHER = {
  clear: { sky: 0x9cc9e8, hemi: [0xffffff, 0x5a8a50, 1.6], sun: [0xffffff, 2.0] },
  rain: { sky: 0x7f8c9b, hemi: [0xc8d4e4, 0x4a6a50, 1.15], sun: [0xc8d4ff, 0.8] },
  night: { sky: 0x0b1020, hemi: [0x8090c0, 0x283038, 0.7], sun: [0x8fa4ff, 0.35] },
};
function applyWeather(w) {
  const s = WEATHER[w];
  scene.background = new THREE.Color(s.sky);
  hemi.color.set(s.hemi[0]); hemi.groundColor.set(s.hemi[1]); hemi.intensity = s.hemi[2];
  sun.color.set(s.sun[0]); sun.intensity = s.sun[1];
  app.dataset.weather = w;
}
applyWeather('clear');

// Rings on the road under the player's car and under the rival the overtake button aims at.
function ring(color, r0, r1, opacity) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.visible = false;
  scene.add(m); return m;
}
const playerRing = ring(0xf5c542, 0.95, 1.2, 0.95), targetRing = ring(0xe5484d, 0.8, 0.92, 0.6);
// Nitro flame: a cyan cone behind the car, shared geometry.
const flameGeo = new THREE.ConeGeometry(0.22, 0.9, 8).rotateX(-Math.PI / 2).translate(0, 0.35, -0.45);
const flameMat = new THREE.MeshBasicMaterial({ color: 0x5ed3e0, transparent: true, opacity: 0.85 });

// ---------- course ----------
let world = null, path = null, laps = 2, weather = 'clear';
async function buildCourse(type, size) {
  if (world) { scene.remove(world.group); disposeGroup(world.group); }
  world = await buildWorld({ type, size, scenery: 220 });
  path = world.path; laps = LAPS[size];
  scene.add(world.group);
  ground.material.color.set(world.ground.color); ground.position.y = world.ground.y;
  view.chooseYaw(world.framePts);
  view.frame(world.framePts, path.y);
  const b = view.bounds, r = Math.max(...world.framePts.map(([x, z]) => Math.hypot(x - b.cx, z - b.cz))) + 10;
  sun.position.set(b.cx + 40, 80, b.cz + 25); sun.target.position.set(b.cx, 0, b.cz);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 300 });
  sun.shadow.camera.updateProjectionMatrix();
}

// ---------- field ----------
let race = null, player = null;
let attract = false, star = null, starUntil = 0; // attract mode: a race of rivals behind the menus
const looks = new Map(); // racer -> car (group, flame, lights) from style.js / fx.js
const pick = (list) => list[Math.floor(rng() * list.length)];
async function buildField(rivalsOnly = false, roster = null, reverseGrid = false) {
  for (const car of looks.values()) scene.remove(car.group);
  looks.clear();
  for (const dot of stripDots.values()) dot.remove();
  stripDots.clear();
  fx.clear();
  const pool = CLASSES.sport, skillIds = Object.keys(SKILLS);
  const names = [...NAMES].sort(() => rng() - 0.5);
  const [lo, hi] = profile ? G.rivalRange(profile) : [4, 7];
  const roll = () => lo + Math.floor(rng() * (hi - lo + 1));
  const entrants = [];
  if (roster) { // a season: the same field every round, plus you with your boons
    entrants.push(...roster.map((e) => ({ ...e, isPlayer: false })));
    entrants.push(SN.applyPerks(G.playerEntrant(profile), profile.season));
  }
  for (let k = 0; k < (roster ? 0 : FIELD); k++) {
    if (!rivalsOnly && k === FIELD - 4) { entrants.push(G.playerEntrant(profile)); continue; } // start near the back
    const model = pick(pool), [drive, weight] = RIVAL_CARS[model[1]] || ['rwd', 1150];
    entrants.push({
      name: names[k], isPlayer: false, model, rc: roll(), ctl: roll(), nrv: roll(), dft: roll(), eng: roll(), grip: roll(), arm: roll(),
      drive, weight, aero: rng() < 0.3 ? 1 : 0, compound: pick(['soft', 'medium', 'medium', 'hard']),
      skills: rng() < 0.35 + (profile ? profile.races : 5) * 0.03 ? [pick(skillIds)] : [],
      style: { paint: rng() < 0.4 ? pick(G.PAINTS.slice(1)) : 'stock', carbonHood: rng() < 0.2, carbonRoof: rng() < 0.12, spoiler: false, glow: weather === 'night' && rng() < 0.3 ? pick(G.GLOWS) : null },
    });
    if (entrants[k].aero) entrants[k].style.spoiler = true;
  }
  const r = createRace({ path, laps, entrants, weather, reverseGrid });
  for (const racer of r.racers) {
    const car = await makeCar(...racer.model, racer.style || {});
    car.group.scale.setScalar(CAR_W / car.width);
    car.flame = new THREE.Mesh(flameGeo, flameMat);
    car.flame.position.z = car.rear; car.flame.visible = false;
    car.group.add(car.flame);
    fx.attachLights(car);
    scene.add(car.group);
    looks.set(racer, car);
  }
  race = r; player = race.racers.find((x) => x.isPlayer) || null; // assigned last: the render loop reads them
  star = race.racers[0]; starUntil = 0;
}

// Position a car on the road, interpolating between centreline samples so it moves smoothly.
const tmp = new THREE.Vector3();
function placeCar(r) {
  const car = looks.get(r), f = r.d / STEP, i = Math.floor(f) % path.n, j = (i + 1) % path.n, t = f - Math.floor(f);
  let dh = path.ph[j] - path.ph[i]; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  const h = path.ph[i] + dh * t;
  const x = path.px[i] + (path.px[j] - path.px[i]) * t, z = path.pz[i] + (path.pz[j] - path.pz[i]) * t;
  car.group.position.set(x + r.lat * Math.cos(h), path.y, z - r.lat * Math.sin(h));
  // a little steer while changing lanes, and the nose swung into the bend while drifting
  car.group.rotation.y = h - (race.laneLat(r.lane, r.d) - r.lat) * 0.3 + r.drift * 0.9;
  car.flame.visible = r.nitroT > 0;
  if (car.flame.visible) car.flame.scale.set(1, 1, 0.8 + Math.random() * 0.5);
}

// ---------- camera ----------
// The camera button cycles the locked views; dragging or pinching switches to free look.
const CAM_MODES = ['follow', 'race', 'track'];
const CAM_LABEL = { follow: 'Follow', race: 'Race', track: 'Track', free: 'Free' };
let camMode = 'follow', moment = null, shake = 0;
const followZoom = () => Math.max(1, view.bounds.w / 16); // about 16 m across the screen
function keyMoment(r, secs, other = null) { moment = { r, other, until: race.clock + secs }; if (attract) { star = r; starUntil = race.clock + secs + 2; } }
function updateCamera(dt) {
  if (camMode !== 'free') {
    let zoom = 1, fx0 = view.bounds.cx, fz0 = view.bounds.cz;
    const at = (r, ahead) => { const g = looks.get(r).group; return [g.position.x + Math.sin(g.rotation.y) * ahead, g.position.z + Math.cos(g.rotation.y) * ahead]; };
    const slow = warp.until > performance.now();
    if (slow && moment && moment.other) { // slow motion: frame both cars
      const [ax, az] = at(moment.r, 0), [bx, bz] = at(moment.other, 0);
      fx0 = (ax + bx) / 2; fz0 = (az + bz) / 2; zoom = followZoom() * 1.25;
    } else if (attract) {
      if (race.clock > starUntil) { star = pick(race.racers.filter((r) => !r.finished)) || star; starUntil = race.clock + 7; }
      [fx0, fz0] = at(star, 2); zoom = followZoom() * 0.85;
    } else if (camMode === 'follow') { [fx0, fz0] = at(player, 3.5); zoom = followZoom(); }
    else if (camMode === 'race' && moment && race.clock < moment.until) { [fx0, fz0] = at(moment.r, 0); zoom = followZoom() * 0.9; }
    view.tx = fx0; view.tz = fz0; view.tzoom = zoom;
  }
  view.update(dt);
  if (shake > 0) { // a short shake when the player's overtake fails
    shake -= dt;
    const s = shake * 0.25 / Math.max(1, view.zoom / followZoom());
    view.camera.position.x += (Math.random() - 0.5) * s; view.camera.position.z += (Math.random() - 0.5) * s;
  }
}
function setCam(mode) { camMode = mode; setText('cam', CAM_LABEL[mode]); }
onTap('cam', () => setCam(camMode === 'free' ? 'follow' : CAM_MODES[(CAM_MODES.indexOf(camMode) + 1) % CAM_MODES.length]));
// free look: one finger pans, two fingers pinch to zoom
const touches = new Map();
let pinch = null;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => { touches.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 }); canvas.setPointerCapture(e.pointerId); });
const lift = (e) => { touches.delete(e.pointerId); pinch = null; };
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId); if (!t) return;
  const dx = e.clientX - t.x, dy = e.clientY - t.y;
  t.x = e.clientX; t.y = e.clientY; t.moved += Math.abs(dx) + Math.abs(dy);
  if (t.moved < 10 && touches.size === 1) return; // a tap with a shaky finger is not a drag
  if (camMode !== 'free') setCam('free');
  if (touches.size === 1) { // move the view with the finger, in ground coordinates
    const wpp = (view.camera.right - view.camera.left) / appW();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), view.dir).normalize();
    const fwd = new THREE.Vector3(-view.dir.x, 0, -view.dir.z).normalize();
    const k = wpp / Math.sin(0.66); // screen height covers more ground at this camera angle
    view.tx -= right.x * dx * wpp - fwd.x * dy * k; view.tz -= right.z * dx * wpp - fwd.z * dy * k;
    view.fx = view.tx; view.fz = view.tz;
  } else if (touches.size === 2) {
    const [a, b] = [...touches.values()], dist = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch) { view.tzoom = Math.max(0.6, Math.min(12, view.tzoom * dist / pinch)); view.zoom = view.tzoom; }
    pinch = dist;
  }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); if (camMode !== 'free') setCam('free');
  view.tzoom = Math.max(0.6, Math.min(12, view.tzoom * Math.exp(-e.deltaY * 0.002)));
}, { passive: false });

// ---------- HUD ----------
// Only touch the DOM when something changed: rewriting a button mid-tap makes phones drop the tap.
const shown = new Map();
function setText(id, text) { if (shown.get(id) !== text) { shown.set(id, text); $(id).textContent = text; } }
function setClass(id, cls, on) { const k = id + '.' + cls; if (shown.get(k) !== on) { shown.set(k, on); $(id).classList.toggle(cls, on); } }
function setStyle(id, prop, val) { const k = id + ':' + prop; if (shown.get(k) !== val) { shown.set(k, val); $(id).style[prop] = val; } }
// Buttons act on pointerdown: immediate, and not lost if the button changes during the tap.
function onTap(id, fn) { $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); fn(e); }); }
let toastTimer = 0;
function toast(text, kind) {
  const t = $('toast'); t.textContent = text; t.className = 'show ' + kind;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ''), 1800);
}
const buzz = (ms) => settings.vibrate && navigator.vibrate && navigator.vibrate(ms);
let target = null, lastPlace = 0, placeFlash = 0;
function hud(dt) {
  const L = path.length;
  setText('pos', `P${player.place || '–'}`);
  setText('field', ` / ${race.racers.filter((r) => !r.dnf).length}`);
  if (phase === 'race' && race.green && laps > 1 && player.lap === laps - 1 && !finalLapShown && !player.finished) {
    finalLapShown = true;
    $('count').textContent = 'FINAL LAP'; setClass('count', 'banner', true); setClass('count', 'roll', false); setClass('count', 'hidden', false);
    setTimeout(() => { setClass('count', 'hidden', true); setClass('count', 'banner', false); }, 1600);
    audio.beep(880, 0.1, 0.25); setTimeout(() => audio.beep(1320, 0.25, 0.25), 140);
  }
  setText('lap', `Lap ${Math.min(laps, Math.max(1, player.lap + 1))}/${laps}`);
  const tags = [Math.abs(player.drift) > 0.12 ? 'drift' : '', player.towT > 0 ? 'slipstream' : '', player.zoneT > 0 ? 'ZONE' : ''].filter(Boolean);
  setText('speed', `${Math.round(player.v * 3.6)} km/h${tags.length ? ' · ' + tags.join(' · ') : ''}`);
  drawStrip();
  // time to the car ahead and behind, at the player's speed
  const others = race.racers.filter((r) => r !== player && !r.dnf && !r.finished);
  const near = (dir) => others.map((r) => race.gap(player, r) * dir).filter((g) => g > 0).reduce((m, g) => Math.min(m, g), Infinity);
  const secs = (g) => (g === Infinity ? '–' : (g / Math.max(4, player.v)).toFixed(1) + 's');
  setText('gaps', `▲ ${secs(near(1))}   ▼ ${secs(near(-1))}`);
  setText('dmgv', `${Math.round(player.damage)}%`); setStyle('dmgbar', 'width', `${Math.round(player.damage)}%`);
  const tires = Math.round(100 - player.wear);
  setText('tirev', `${player.compound[0].toUpperCase()} · ${tires}%`); setStyle('tirebar', 'width', `${tires}%`);
  // flash the position green or red when it changes
  if (lastPlace && player.place !== lastPlace && phase === 'race') {
    setClass('pos', 'up', player.place < lastPlace); setClass('pos', 'down', player.place > lastPlace); placeFlash = 0.8;
  }
  lastPlace = player.place;
  if (placeFlash > 0 && (placeFlash -= dt) <= 0) { setClass('pos', 'up', false); setClass('pos', 'down', false); }
  const racing = phase === 'race' && race.green && !player.finished && !player.dnf;
  setText('nitro-n', `×${player.nitro}`); setClass('nitro', 'off', !racing || player.nitro <= 0);
  setText('risk-n', `×${player.risk}`); setClass('risk', 'off', !racing || (player.risk <= 0 && !player.riskOn));
  setClass('risk', 'on', player.riskOn);
  setClass('speedlines', 'on', player.nitroT > 0 || player.zoneT > 0);
  // overtake button: ready (yellow), waiting for room (grey, how far to the next passing place),
  // or nothing to do (grey, no odds)
  target = racing ? race.carAhead(player, 7) : null;
  let ready = false, odds = '', sub = racing ? 'Clear road ahead' : phase === 'race' && !race.green ? 'Rolling start · hold position' : '';
  if (target) {
    const room = race.freeLane(player) !== null, pct = race.overtakeChance(player, target);
    odds = `${pct}%`;
    if (player.pass) sub = `Going past ${target.name}…`;
    else if (race.clock - player.lastTry < RETRY_TIME) sub = 'Get ready…';
    else if (room) { ready = true; sub = `vs ${target.name} · ${race.straightness(player.d) > 0.5 ? 'straight' : 'bend'}`; }
    else {
      const m = race.nextPassingPlace(player.d, player);
      sub = `No room · ${m === Infinity ? 'road too narrow' : m < 8 ? 'opening up' : 'passing place in ' + Math.round(m / 10) * 10 + ' m'}`;
    }
    setText('tag', `${target.name} · ${pct}%`);
  }
  setClass('overtake', 'off', !ready); setClass('overtake', 'wait', !!target && !ready);
  setText('ot-odds', odds); setText('ot-sub', sub);
  setText('nitro-lbl', ready && player.nitro > 0 ? 'Nitro pass' : 'Nitro');
  // name tag over the targeted rival
  targetRing.visible = !!target;
  setClass('tag', 'hidden', !target);
  if (target) {
    const g = looks.get(target).group;
    tmp.set(g.position.x, g.position.y + 1.6, g.position.z).project(view.camera);
    $('tag').style.transform = `translate(${((tmp.x + 1) / 2 * appW()).toFixed(0)}px, ${((1 - tmp.y) / 2 * appH()).toFixed(0)}px) translate(-50%, -100%)`;
    targetRing.position.set(g.position.x, path.y + 0.03, g.position.z);
  }
}
onTap('overtake', () => {
  if (phase !== 'race' || player.finished || player.dnf) return;
  if (!target) return toast('No one close ahead', 'bad');
  if (race.clock - player.lastTry < RETRY_TIME) return;
  if (race.attemptOvertake(player, target) === 'blocked') toast('No room to pass here', 'bad');
});
onTap('nitro', () => {
  if (phase !== 'race') return;
  const res = race.useNitro(player);
  if (res === 'boxed') toast('Boxed in: save nitro for a passing place', 'bad');
  else if (res === 'boost') { toast('Nitro!', 'good'); buzz(20); }
  if (res === 'boost' || res === 'ok' || res === 'fail') audio.play('nitro', { volume: 0.6 });
  else if (res === 'blocked') toast('No room to pass here', 'bad');
});
onTap('risk', () => { if (phase === 'race' && race.useRisk(player)) toast(`Risk ready: +${20 + player.nrv}% on your next overtake`, 'good'); });

// Race strip: every car as a dot along the whole race distance, you in yellow, your target in red.
const stripDots = new Map();
function drawStrip() {
  const strip = $('strip'), total = laps * path.length;
  for (const r of race.racers) {
    let dot = stripDots.get(r);
    if (!dot) { dot = document.createElement('i'); strip.appendChild(dot); stripDots.set(r, dot); }
    const pct = Math.max(0, Math.min(100, race.prog(r) / total * 100));
    dot.style.left = pct.toFixed(2) + '%';
    dot.className = r.isPlayer ? 'me' : r === target ? 'tgt' : r.dnf ? 'out' : '';
  }
}

// ---------- big moments: cut-ins and slow motion ----------
// Cut-in: a slanted banner with the driver and the move they just pulled, one at a time.
const cutQueue = [];
let cutBusy = false;
function cutin(r, title, sub, cls = null, ms = 1500) {
  if (cutQueue.length > 2) return;
  cutQueue.push({ r, title, sub, cls, ms });
  if (!cutBusy) nextCutin();
}
function nextCutin() {
  const c = cutQueue.shift(); if (!c) { cutBusy = false; return; }
  cutBusy = true;
  const el = $('cutin');
  el.className = c.cls || (c.r.isPlayer ? 'mine' : 'theirs');
  $('cut-name').textContent = c.r.isPlayer ? 'YOU' : c.r.name.toUpperCase();
  $('cut-title').textContent = c.title; $('cut-sub').textContent = c.sub || '';
  void el.offsetWidth; el.classList.add('show');
  setTimeout(() => { el.classList.remove('show'); setTimeout(nextCutin, 250); }, c.ms);
}
// Slow motion for a moment of real time (the simulation runs slower, the camera frames it).
const warp = { until: 0, scale: 1 };
function slowmo(secs, scale) { warp.until = performance.now() + secs * 1000; warp.scale = scale; }

// What happened in the simulation this frame, turned into messages, effects and camera moments.
function handleEvents() {
  for (const e of race.events) {
    const involvesMe = !!player && ((e.a && e.a.isPlayer) || (e.b && e.b.isPlayer));
    if (attract) { // behind the menus: just the spectacle
      if (e.type === 'overtake' && e.contact) { const ga = looks.get(e.a).group.position, gb = looks.get(e.b).group.position; fx.sparks(tmp.set((ga.x + gb.x) / 2, path.y, (ga.z + gb.z) / 2)); }
      if (e.type === 'battle' || (e.type === 'overtake' && e.ok)) keyMoment(e.a, 2.5, e.b);
      continue;
    }
    if (e.type === 'green') {
      $('count').textContent = 'GO!'; setClass('count', 'roll', false);
      setTimeout(() => setClass('count', 'hidden', true), 900);
      audio.beep(1320, 0.35, 0.3); buzz(30);
      continue;
    }
    if (e.type === 'overtake') {
      const mine = e.a.isPlayer;
      if (e.contact) { // the cars touch: sparks between them
        const ga = looks.get(e.a).group.position, gb = looks.get(e.b).group.position;
        fx.sparks(tmp.set((ga.x + gb.x) / 2, path.y, (ga.z + gb.z) / 2));
      }
      if (involvesMe) {
        const good = mine === e.ok;
        // a won overtake is announced when it starts; 'passed' below confirms it once the car is by
        toast(mine ? (e.ok ? `Going past ${e.b.name}… (${e.chance}%)` : `${e.contact ? 'Contact! ' : ''}${e.b.name} shut the door (${e.chance}%)`)
          : (e.ok ? `${e.a.name} is coming past` : `You held off ${e.a.name}`), good ? 'good' : 'bad');
        keyMoment(e.a, 2.6, e.b);
        if (mine && e.contact) { shake = 0.35; buzz(60); }
        if (e.contact) audio.play('hit', { volume: 0.7 });
      } else if (Math.abs(race.gap(player, e.a)) < 25) keyMoment(e.a, 2.0, e.b);
    } else if (e.type === 'passed' && involvesMe && (e.a.nemesis || e.b.nemesis) && nemesisMoments < 3) {
      nemesisMoments++;
      if (e.a.nemesis) { cutin(e.a, e.a.title, pick(['"Too slow."', '"Is that all?"', '"Watch closely."', '"This road is mine."']), 'nemesis', 1800); toast(`${e.a.name} got past you`, 'bad'); }
      else { cutin(player, 'Passed the nemesis!', `${e.b.name}: "...Interesting."`, 'mine', 1800); toast(`Passed ${e.b.name}!`, 'good'); audio.play('pass', { volume: 0.7 }); }
      slowmo(0.8, 0.4); keyMoment(e.a, 2.2, e.b);
    } else if (e.type === 'passed' && involvesMe) {
      toast(e.a.isPlayer ? `Passed ${e.b.name}!` : `${e.a.name} got past you`, e.a.isPlayer ? 'good' : 'bad');
      if (e.a.isPlayer) { buzz(25); audio.play('pass', { volume: 0.6 }); }
    } else if (e.type === 'skill') {
      // your own moves always get a cut-in; a rival's only when it's used on you
      if (e.a.isPlayer || (e.b && e.b.isPlayer)) {
        const s = SKILLS[e.skill];
        cutin(e.a, s.label, e.b ? (e.a.isPlayer ? `on ${e.b.name}` : 'on you') : s.what);
        if (e.a.isPlayer) slowmo(0.5, 0.5);
        audio.play('skill', { volume: 0.5, rate: e.a.isPlayer ? 1 : 0.8 });
      }
    } else if (e.type === 'battle' && involvesMe) {
      toast('Side by side!', 'good'); keyMoment(e.a, 1.4, e.b); slowmo(1.1, 0.35);
    } else if (e.type === 'photo' && (involvesMe || e.a.place <= 3)) {
      toast(`Photo finish! ${e.a.isPlayer ? 'You' : e.a.name} by ${(e.margin * 1000).toFixed(0)} ms`, involvesMe && e.a.isPlayer ? 'good' : 'bad');
      keyMoment(e.a, 1.5, e.b); slowmo(1.0, 0.25);
    } else if (e.type === 'dnf') {
      if (e.a.isPlayer) { toast('Wrecked!', 'bad'); buzz([80, 40, 80]); audio.play('wreck'); setTimeout(endRace, 1500); }
      else toast(`${e.a.name} is out!`, 'bad');
      fx.sparks(looks.get(e.a).group.position, 40);
      keyMoment(e.a, 2.0);
    } else if (e.type === 'finish' && e.a.isPlayer) {
      toast(player.place === 1 ? 'You win!' : `Finished P${player.place}`, 'good');
      audio.play(player.place === 1 ? 'win' : player.place <= 3 ? 'finish' : 'lose', { volume: 0.8 }); audio.engineOff();
      setTimeout(endRace, 1800);
    }
  }
  race.events.length = 0;
}

// ---------- garage ----------
let tab = 'tune';
const money = (n) => '$' + n.toLocaleString('en-US');
const pips = (base, total) => `<span class="pips">${Array.from({ length: 10 }, (_, k) => `<i class="${k < base ? 'b' : k < total ? 'f' : ''}"></i>`).join('')}</span>`;
const btn = (label, act, key, can = true, extra = '') => `<button class="buy ${can ? '' : 'off'} ${extra}" data-act="${act}" data-key="${key}" type="button">${label}</button>`;
function statRow(label, what, base, total, cost, action, key) {
  return `<div class="row"><div class="info"><div class="name"><span>${label}</span><span>${total}</span></div>${pips(base, total)}<div class="what">${what}</div></div>
    ${btn(cost === null ? 'Max' : '+1 · ' + money(cost), action, key, cost !== null && cost <= profile.cash)}</div>`;
}
function modRow(key) {
  const m = G.MODS[key], lvl = profile.cars[profile.current][key] || 0, cost = G.modCost(profile, key);
  const label = cost === null ? (m.max > 1 ? `Level ${lvl}` : 'Fitted') : money(cost);
  return `<div class="row"><div class="info"><div class="name"><span>${m.label}${m.max > 1 ? ` <small class="muted">${lvl}/${m.max}</small>` : ''}</span></div><div class="what">${m.what}</div></div>
    ${btn(label, 'mod', key, cost !== null && cost <= profile.cash)}</div>`;
}
function renderGarage() {
  const p = profile, car = G.CARS[p.current], st = G.carStats(p), up = p.cars[p.current];
  $('g-cash').textContent = money(p.cash);
  $('g-record').textContent = `${p.races} races · ${p.wins} wins · ${p.podiums} podiums`;
  $('g-car').textContent = car.label;
  $('g-blurb').textContent = `${G.DRIVE_LABEL[car.drive]} · ${G.carWeight(p)} kg. ${car.blurb}`;
  $('g-dmg').textContent = `${up.damage}%`; $('g-dmgbar').style.width = `${up.damage}%`;
  const rc = G.repairCost(p);
  $('g-repair').textContent = rc ? `Repair · ${money(rc)}` : 'No damage';
  $('g-repair').classList.toggle('off', !rc || rc > p.cash);
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  let html = '';
  if (tab === 'tune') { // car base stat shown in blue, upgrades in cyan
    html = '<p class="small muted">Blue is the car as built, cyan is your upgrades.</p>'
      + G.CAR_PARTS.map((part) => statRow(part.label, part.what, car[part.key], st[part.key], G.upgradeCost(p, part.key), 'upgrade', part.key)).join('')
      + modRow('turbo') + modRow('aero')
      + `<div class="row col"><div class="name">Tire compound <small class="muted">for the next race</small></div><div class="chips">${Object.entries(G.COMPOUNDS).map(([k, w]) => btn(w.split(':')[0], 'compound', k, true, up.compound === k ? 'sel' : 'ghost')).join('')}</div><div class="what">${G.COMPOUNDS[up.compound]}</div></div>`;
  } else if (tab === 'style') {
    html = `<div class="row col"><div class="name">Paint</div><div class="swatches">${G.PAINTS.map((c) => `<button type="button" class="sw ${up.paint === c ? 'sel' : ''}" data-act="paint" data-key="${c}" style="background:${c === 'stock' ? 'conic-gradient(#e5484d,#f5c542,#7fd46a,#3b82f6,#e5484d)' : c}" aria-label="${c === 'stock' ? 'Factory colour' : 'Paint ' + c}"></button>`).join('')}</div></div>`
      + modRow('carbonHood') + modRow('carbonRoof') + modRow('glow')
      + (up.glow ? `<div class="row col"><div class="name">Glow colour</div><div class="swatches">${G.GLOWS.map((c) => `<button type="button" class="sw ${up.glowColor === c ? 'sel' : ''}" data-act="glowc" data-key="${c}" style="background:${c}" aria-label="Glow ${c}"></button>`).join('')}</div></div>` : '');
  } else if (tab === 'driver') {
    html = G.DRIVER_SKILLS.map((sk) => statRow(sk.label, sk.what, 0, p.driver[sk.key], G.trainCost(p, sk.key), 'train', sk.key)).join('');
  } else if (tab === 'skills') {
    html = `<p class="small muted">Signature moves. Equip up to ${G.SKILL_SLOTS}; they trigger by themselves in the race.</p>` + Object.entries(SKILLS).map(([id, s]) => {
      const owned = p.skills.owned.includes(id), on = p.skills.equipped.includes(id);
      const b = owned ? btn(on ? 'Equipped' : 'Equip', 'equip', id, true, on ? 'sel' : 'ghost') : btn(money(G.SKILL_PRICE[id]), 'skill', id, G.SKILL_PRICE[id] <= p.cash);
      return `<div class="row"><div class="info"><div class="name"><span>${s.label}</span></div><div class="what">${s.what}</div></div>${b}</div>`;
    }).join('');
  } else {
    html = Object.entries(G.CARS).map(([id, c]) => {
      const owned = !!p.cars[id], here = p.current === id, s2 = G.carStats(p, id);
      const b = here ? btn('Driving', 'none', id, false) : owned ? btn('Drive', 'select', id) : btn(money(c.price), 'buy', id, c.price <= p.cash);
      return `<div class="row"><div class="info"><div class="name"><span>${c.label}</span><small class="muted">${G.DRIVE_LABEL[c.drive]} · ${owned ? G.carWeight(p, id) : c.weight} kg</small></div><div class="stats3"><span>Engine ${s2.eng}</span><span>Tires ${s2.grip}</span><span>Armour ${s2.arm}</span></div><div class="what">${c.blurb}</div></div>${b}</div>`;
    }).join('');
  }
  $('g-rows').innerHTML = html;
  showPreview();
}
$('g-rows').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const { act, key } = b.dataset, p = profile;
  const actions = {
    upgrade: () => G.upgrade(p, key), train: () => G.train(p, key), buy: () => G.buyCar(p, key), select: () => G.selectCar(p, key),
    mod: () => G.buyMod(p, key), paint: () => G.setPaint(p, key), glowc: () => G.setGlowColor(p, key), compound: () => G.setCompound(p, key),
    skill: () => G.buySkill(p, key), equip: () => G.toggleSkill(p, key) || (toast(`Only ${G.SKILL_SLOTS} skills at once: unequip one first`, 'bad'), true), none: () => true,
  };
  const cash = p.cash;
  if (!actions[act]()) { toast('Not enough cash', 'bad'); audio.play('error', { volume: 0.6 }); } else if (p.cash < cash) audio.play('coin', { volume: 0.6 });
  renderGarage();
});
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; renderGarage(); }));
$('g-repair').addEventListener('click', () => { if (G.repair(profile)) { audio.play('coin', { volume: 0.6 }); renderGarage(); } else if (G.repairCost(profile)) { toast('Not enough cash', 'bad'); audio.play('error', { volume: 0.6 }); } });

// A small turntable showing the current car, exactly as styled.
const pv = { renderer: new THREE.WebGLRenderer({ canvas: $('preview'), antialias: true, alpha: true }), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(30, 150 / 102, 0.1, 50), car: null, key: null };
pv.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); pv.renderer.setSize(150, 102, false);
pv.scene.add(new THREE.HemisphereLight(0xffffff, 0x445066, 2.2));
const pvSun = new THREE.DirectionalLight(0xffffff, 1.6); pvSun.position.set(3, 5, 4); pv.scene.add(pvSun);
pv.camera.position.set(0, 2.4, 5.2); pv.camera.lookAt(0, 0.35, 0);
async function showPreview() {
  const id = profile.current, style = G.carStyle(profile), key = id + JSON.stringify(style);
  if (pv.key === key) return;
  pv.key = key;
  const car = await makeCar(G.CARS[id].kit, id, style);
  if (pv.key !== key) return; // a newer change arrived while loading
  if (pv.car) pv.scene.remove(pv.car.group);
  car.group.scale.setScalar(1.6 / car.width);
  if (pv.car) car.group.rotation.y = pv.car.group.rotation.y;
  pv.car = car; pv.scene.add(car.group);
}

// ---------- flow ----------
// Screens: title → menu → garage → race → results → garage … Behind every menu a race of rivals
// runs by itself (attract mode), so the app always has something moving.
const SCREENS = ['title', 'menu', 'newname', 'profiles', 'pdetail', 'settings', 'credits', 'garage', 'season', 'draft', 'send', 'quali', 'results'];
let screen = 'title';
function show(id) {
  screen = id || 'race';
  for (const s of SCREENS) setClass(s, 'hidden', s !== id);
  if (id === 'garage') { renderGarage(); renderSeasonCard(); $('g-name').textContent = profile.driver.name; }
  measure();
}
let finalLapShown = false, nemesisMoments = 0;
let phase = 'attract', countdown = -2, lastBeep = 0, attractBusy = false, courseType = 'mountain';
const COURSE_NAME = { mountain: 'Mountain pass', lake: 'Lake road', island: 'Island coast', seaside: 'Seaside highway', circuit: 'Race circuit' };
async function startAttract() {
  if (attractBusy) return;
  attractBusy = true; attract = true; phase = 'attract';
  setClass('hud', 'hidden', true); setClass('controls', 'hidden', true); setClass('count', 'hidden', true);
  playerRing.visible = false; targetRing.visible = false; setClass('tag', 'hidden', true); setClass('speedlines', 'on', false);
  audio.engineOff();
  setSeed(seed++);
  weather = pick(['clear', 'clear', 'night', 'rain']); applyWeather(weather);
  await buildCourse(pick(['mountain', 'lake', 'seaside', 'island', 'circuit']), 'm');
  await buildField(true);
  race.racers.forEach(placeCar);
  moment = null; setCam('follow');
  const g = looks.get(star).group;
  view.tx = g.position.x; view.tz = g.position.z; view.tzoom = followZoom() * 0.85; view.jump();
  fx.setWeather(weather, g.position);
  attractBusy = false; measure();
}
let offer = null; // the season route being raced, or null for a quick race
async function newRace(route = null) {
  if (attractBusy) return;
  phase = 'loading'; attract = false; offer = route;
  for (const s of SCREENS) setClass(s, 'hidden', true);
  setClass('loading', 'hidden', false);
  setSeed(seed++);
  const w = route ? route.weather : $('weather').value;
  weather = w === 'random' ? pick(['clear', 'clear', 'rain', 'night']) : w;
  applyWeather(weather);
  courseType = route ? route.course : $('course').value;
  await buildCourse(courseType, route ? route.size : $('size').value);
  if (route) await buildField(false, SN.roundRivals(profile.season, route), route.twist === 'reverse');
  else await buildField();
  moment = null; lastPlace = 0; finalLapShown = false; nemesisMoments = 0;
  race.racers.forEach(placeCar);
  setCam('follow');
  const g = looks.get(player).group;
  view.tx = g.position.x; view.tz = g.position.z; view.tzoom = followZoom(); view.jump();
  fx.setWeather(weather, g.position);
  setClass('loading', 'hidden', true);
  playerRing.visible = true;
  // qualifying results: the order everyone rolls out in
  const pole = race.qualifying[0].time, fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
  $('q-list').innerHTML = race.qualifying.map(({ racer, time }, k) => `<li class="${racer.isPlayer ? 'me' : ''} ${k === 0 ? 'pole' : ''}"><span>${k + 1}</span><b>${racer.isPlayer ? racer.name + ' (you)' : racer.name}</b><em>${k === 0 ? fmt(time) + ' · pole' : '+' + (time - pole).toFixed(2)}</em></li>`).join('');
  const reverse = offer && offer.twist === 'reverse';
  $('q-sub').textContent = `${offer ? `Round ${profile.season.round + 1}/${SN.ROUNDS} · ${SN.TWISTS[offer.twist].label} · ` : ''}${COURSE_NAME[courseType] || 'Course'} · ${Math.round(path.length)} m · ${laps} lap${laps > 1 ? 's' : ''}${weather !== 'clear' ? ' · ' + (weather === 'rain' ? 'rain' : 'night') : ''}. ${reverse ? 'Reverse grid: fastest at the back.' : 'Fastest lap starts at the front.'} You start P${player.grid}.`;
  phase = 'quali'; show('quali');
  audio.play('confirm', { volume: 0.5 });
  // the nemesis introduces themselves
  const nem = race.racers.find((r) => r.nemesis);
  if (nem) setTimeout(() => { cutin(nem, nem.title, `"${nem.line}"`, 'nemesis', 2600); audio.play('skill', { volume: 0.6, rate: 0.7 }); }, 400);
}
// Rolling start: everyone eases off the grid in single file at pace; when the last car crosses
// the line it's green and the race is on.
$('q-go').addEventListener('click', () => {
  if (phase !== 'quali') return;
  show(null);
  setClass('hud', 'hidden', false); setClass('controls', 'hidden', false);
  measure();
  phase = 'race'; countdown = -2;
  $('count').innerHTML = 'ROLLING START<small>No passing until the last car crosses the line</small>';
  setClass('count', 'roll', true); setClass('count', 'hidden', false);
  audio.music('race'); audio.engineOn();
  if (weather !== 'clear') toast(weather === 'rain' ? 'Rain: less grip for everyone' : 'Night race', 'good');
});
function endRace() {
  if (phase === 'done') return;
  phase = 'done';
  audio.engineOff();
  const rows = race.standings(), pi = rows.indexOf(player);
  const mul = offer ? SN.prizeMultiplier(profile.season, offer) : 1;
  const prize = G.recordRace(profile, pi + 1, player.damage, player.dnf, mul);
  let round = null;
  if (offer) {
    const se = profile.season, car = profile.cars[profile.current];
    round = SN.recordRound(se, offer, rows.map((r) => r.name), player.name, player.dnf);
    profile.cash += round.grudgeBonus;
    SN.afterRaceRepairs(se, car);
    G.saveProfile(profile);
  }
  $('result-title').textContent = player.dnf ? 'Wrecked!' : pi === 0 ? 'You win!' : `You finished P${pi + 1}`;
  $('result-cash').textContent = player.dnf ? 'No prize money · the car needs repairs' : `+$${prize}${player.damage >= 1 ? ` · ${Math.round(player.damage)}% damage to repair` : ''}`;
  const gained = player.grid - (pi + 1);
  if (!player.dnf) $('result-cash').textContent += ` · ${gained > 0 ? `gained ${gained} place${gained > 1 ? 's' : ''}` : gained < 0 ? `lost ${-gained}` : 'held your place'}`;
  $('result-list').innerHTML = rows.map((r, k) => `<li class="${r.isPlayer ? 'me' : ''}"><span>${k + 1}</span>${r.name}${r.skills.length ? ` <small class="muted">${SKILLS[r.skills[0]].label}</small>` : ''}${r.dnf ? ' · out' : ''}</li>`).join('');
  $('result-season').innerHTML = round ? seasonResultHtml(round) : '';
  $('again').textContent = round ? 'Continue' : 'Race again';
  setClass('setup', 'hidden', !!round); setClass('again', 'wide', !!round);
  setClass('controls', 'hidden', true);
  targetRing.visible = false; setClass('tag', 'hidden', true); setClass('speedlines', 'on', false);
  if (prize) setTimeout(() => audio.play('coin', { volume: 0.7 }), 600);
  if (round && !round.made) setTimeout(() => audio.play('lose', { volume: 0.7 }), 900);
  show('results');
}
$('start').addEventListener('click', () => newRace());
$('again').addEventListener('click', () => {
  if (!offer) return newRace();
  const se = profile.season;
  if (se.over) showSeasonEnd(); else showDraft();
});
$('setup').addEventListener('click', openGarage);
function openGarage() {
  if (updateReady) { location.reload(); return; }
  audio.music('title');
  setClass('hud', 'hidden', true); setClass('controls', 'hidden', true);
  show('garage');
  if (!attract) startAttract();
}

// ---------- seasons ----------
const esc = (t) => String(t).replace(/[<&>]/g, '');
const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
function tableHtml(se, cutAt = 0, limit = 10) {
  return SN.standings(se).slice(0, limit).map((r, k) => {
    const rival = se.roster.find((x) => x.name === r.name);
    return `<li class="${r.name === profile.driver.name ? 'me' : rival && rival.nemesis ? 'nem' : ''} ${cutAt && k === cutAt - 1 ? 'cut' : ''}"><span>${k + 1}</span><b>${esc(r.name)}${rival && rival.nemesis ? ' ★' : ''}</b><em>${r.pts}</em></li>`;
  }).join('');
}
function seasonResultHtml(rd) {
  const se = profile.season, pos = SN.standings(se).findIndex((r) => r.name === profile.driver.name) + 1;
  const verdict = rd.final ? (se.champion ? '<b style="color:#F5C542">CHAMPION!</b>' : `Final round done.`)
    : rd.made ? `<b style="color:#7FD46A">Through to round ${se.round + 1}</b> (needed top ${rd.cut})` : `<b style="color:#F0646C">Eliminated</b>${rd.place ? ` · needed top ${rd.cut}` : ''}`;
  return `<p class="small">+${rd.points} points · ${ord(pos)} in the championship · ${verdict}${rd.beatNemesis ? ' · beat the nemesis' : ''}${rd.grudgeBonus ? ` · +$${rd.grudgeBonus} grudge bonus` : ''}</p>`;
}
function routeHtml(o, k) {
  const t = SN.TWISTS[o.twist];
  return `<button type="button" class="card" data-k="${k}"><span class="tw">${t.label}</span><b>${COURSE_NAME[o.course]}</b>
    <small>${{ s: 'Short · 3 laps', m: 'Medium · 2 laps', l: 'Long · 1 lap' }[o.size]} · ${{ clear: 'Clear', rain: 'Rain', night: 'Night' }[o.weather]}</small><small>${t.what}</small></button>`;
}
function showSeason() {
  const se = profile.season; if (!se) return openGarage();
  const nem = se.roster.find((r) => r.nemesis);
  $('s-round').textContent = `Season · Round ${se.round + 1}/${se.rounds}${se.round === se.rounds - 1 ? ' · FINAL' : ''}`;
  $('s-nemesis').innerHTML = `<span class="k">NEMESIS</span><b>${esc(nem.name)}</b><i>${esc(nem.title)}</i><small>${SKILLS[nem.skills[0]].label} · ${se.points[nem.name]} pts</small>`;
  const cut = SN.CUT[se.round];
  $('s-cut').textContent = se.round === se.rounds - 1 ? 'the final: win it all' : `finish top ${cut} next round or you're out`;
  $('s-table').innerHTML = tableHtml(se, 0, 5);
  const perks = Object.entries(se.perks);
  $('s-perks').innerHTML = perks.length ? perks.map(([id, n]) => `<span class="chip">${SN.PERKS[id].label}${n > 1 ? ' ×' + n : ''}${id === 'borrowed' && se.borrowed ? ': ' + SKILLS[se.borrowed].label : ''}</span>`).join('') : '<span class="small muted">None yet. Make the cut to draft one.</span>';
  $('s-routes').innerHTML = se.offers.map(routeHtml).join('');
  show('season');
}
$('s-routes').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) newRace(profile.season.offers[+b.dataset.k]); });
$('s-garage').addEventListener('click', openGarage);
$('s-retire').addEventListener('click', () => {
  if (!confirm('Retire from this season? You keep your cash and car; boons are lost. You still earn Fame for the rounds you survived.')) return;
  profile.season.over = true; showSeasonEnd();
});
function startSeason() {
  profile.season = SN.newSeason(profile, G.rivalRange(profile));
  G.saveProfile(profile);
  audio.play('confirm', { volume: 0.7 });
  showSeason();
  const nem = profile.season.roster.find((r) => r.nemesis);
  cutin({ name: nem.name }, nem.title, `"${nem.line}"`, 'nemesis', 2600);
}
$('g-go').addEventListener('click', () => (profile.season ? showSeason() : startSeason()));
function renderSeasonCard() {
  const se = profile.season;
  $('g-season').innerHTML = se ? `<div class="seasoncard">Season in progress · <b>Round ${se.round + 1}/${se.rounds}</b> · ${ord(SN.standings(se).findIndex((r) => r.name === profile.driver.name) + 1)} in the championship · ${Object.keys(se.perks).length} boons</div>`
    : `<div class="seasoncard"><b>${SN.RANKS[SN.rankOf(profile.fame)].label}</b> · ${profile.fame} Fame · ${profile.seasons} seasons · ${profile.titles} titles. Five rounds, a cut line every round, one nemesis.</div>`;
  $('g-go').textContent = se ? 'Continue season' : 'Start a season';
}
function showDraft() {
  const se = profile.season;
  if (!se.draft) return showSeason();
  $('d-cards').innerHTML = se.draft.map((id) => { const pk = SN.PERKS[id], n = se.perks[id] || 0; return `<button type="button" class="card boon" data-id="${id}"><span class="tw">Boon${n ? ` · level ${n + 1}` : ''}</span><b>${pk.label}</b><small>${pk.what}</small></button>`; }).join('');
  $('d-reroll').textContent = se.rerolls > 0 ? `Reroll (${se.rerolls} left)` : 'No rerolls · rank up for more';
  $('d-reroll').classList.toggle('off', se.rerolls <= 0);
  show('draft');
}
$('d-cards').addEventListener('click', (e) => {
  const b = e.target.closest('[data-id]'); if (!b) return;
  const msg = SN.takePerk(profile.season, b.dataset.id, profile, profile.cars[profile.current]);
  G.saveProfile(profile); audio.play('skill', { volume: 0.6 });
  toast(msg || `${SN.PERKS[b.dataset.id].label}!`, 'good');
  showSeason();
});
$('d-reroll').addEventListener('click', () => { if (SN.reroll(profile.season)) { G.saveProfile(profile); showDraft(); } });
function showSeasonEnd() {
  const se = profile.season, rw = SN.seasonRewards(se, profile.driver.name);
  const before = SN.rankOf(profile.fame);
  profile.fame += rw.fame; profile.cash += rw.cash; profile.seasons++; if (rw.champion) profile.titles++;
  const after = SN.rankOf(profile.fame);
  $('e-title').textContent = rw.champion ? 'CHAMPION!' : rw.finished ? `Season over · ${ord(rw.pos)}` : 'Eliminated';
  $('e-sub').textContent = rw.champion ? `You took the title from ${se.roster.find((r) => r.nemesis).name} and the rest. The roads will remember this.`
    : rw.finished ? 'You made it to the end. Next time, the title.' : `Out after ${se.results.length} round${se.results.length > 1 ? 's' : ''}. Cash, cars and upgrades are yours to keep; build up and go again.`;
  $('e-table').innerHTML = tableHtml(se, 0, 5);
  $('e-rewards').innerHTML = `<div><b>+${rw.fame}</b>Fame</div><div><b>+$${rw.cash}</b>season bonus</div><div><b>${rw.wins}</b>round wins</div><div><b>${SN.RANKS[after].label}</b>${after > before ? 'rank up!' : 'rank'}</div>`;
  profile.season = null; G.saveProfile(profile);
  audio.play(rw.champion ? 'win' : rw.finished ? 'finish' : 'lose', { volume: 0.8 });
  show('send');
  if (after > before) setTimeout(() => toast(`Rank up: ${SN.RANKS[after].label}! +1 boon reroll per season`, 'good'), 900);
}
$('e-done').addEventListener('click', openGarage);

// title: the first tap also unlocks sound (browsers need a tap before audio may play)
function leaveTitle() {
  if (screen !== 'title') return;
  audio.unlock(); audio.music('title'); audio.play('confirm', { volume: 0.7 });
  profile ? showMenu() : show('newname');
}
$('title').addEventListener('pointerdown', leaveTitle);
addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') leaveTitle(); });
// every button clicks
app.addEventListener('pointerdown', (e) => { if (e.target.closest('button') && screen !== 'title') audio.play('click', { volume: 0.35 }); }, true);

const initials = (n) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
const hueOf = (n) => [...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
function avatar(el, name) { el.textContent = initials(name); el.style.background = `hsl(${hueOf(name)} 70% 62%)`; }
function showMenu() {
  avatar($('m-avatar'), profile.driver.name);
  $('m-name').textContent = profile.driver.name;
  $('m-stats').textContent = `${SN.RANKS[SN.rankOf(profile.fame)].label} · $${profile.cash.toLocaleString('en-US')} · ${profile.wins} wins${profile.titles ? ` · ${profile.titles} title${profile.titles > 1 ? 's' : ''}` : ''}`;
  $('m-play').textContent = profile.season ? 'Continue season' : profile.races ? 'Continue' : 'Play';
  show('menu');
}
$('m-play').addEventListener('click', openGarage);
$('m-profile').addEventListener('click', showProfiles);
$('m-profiles').addEventListener('click', showProfiles);
$('m-settings').addEventListener('click', showSettings);
$('m-credits').addEventListener('click', () => show('credits'));
$('g-back').addEventListener('click', showMenu);
document.querySelectorAll('#profiles .back, #settings .back, #credits .back').forEach((b) => b.addEventListener('click', () => { audio.play('back', { volume: 0.5 }); profile ? showMenu() : show('newname'); }));
document.querySelector('#pdetail .back').addEventListener('click', () => { audio.play('back', { volume: 0.5 }); showProfiles(); });

// first run
function createFrom(input) {
  const name = S.cleanName($(input).value);
  if (!name) { toast('Type a name first', 'bad'); audio.play('error', { volume: 0.6 }); return; }
  profile = G.createProfile(name); $(input).value = '';
  audio.play('confirm', { volume: 0.7 }); showMenu();
}
$('nn-go').addEventListener('click', () => createFrom('nn-input'));
$('nn-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') createFrom('nn-input'); });
$('nn-import').addEventListener('click', showProfiles);

// profiles
function showProfiles() {
  const list = S.listProfiles(), active = profile ? profile.id : null;
  $('p-list').innerHTML = list.length ? list.map((p) => { const id = p.id; return `<button type="button" class="row prow ${id === active ? 'active' : ''}" data-id="${id}">
    <span class="avatar" style="background:hsl(${hueOf(p.driver.name)} 70% 62%)">${initials(p.driver.name).replace(/[<&]/g, '')}</span>
    <span class="info"><span class="name"><span>${p.driver.name.replace(/[<&]/g, '')}</span>${id === active ? '<small class="muted">playing</small>' : ''}</span>
    <span class="what">$${p.cash.toLocaleString('en-US')} · ${p.races} races · ${p.wins} wins</span></span><span class="chev">›</span></button>`; }).join('')
    : '<p class="small muted">No profiles on this device yet.</p>';
  show('profiles');
}
let detailId = null;
$('p-list').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) showDetail(b.dataset.id); });
function showDetail(id) {
  const p = S.listProfiles().find((x) => x.id === id); if (!p) return showProfiles();
  detailId = id;
  $('pd-title').textContent = p.driver.name; $('pd-name').value = p.driver.name;
  $('pd-code').textContent = G.transferCode(p);
  $('pd-share').classList.toggle('hidden', !navigator.share);
  $('pd-play').textContent = profile && profile.id === id ? 'Back to the menu' : 'Play as this driver';
  show('pdetail');
}
$('p-create').addEventListener('click', () => createFrom('p-newname'));
$('p-import').addEventListener('click', () => {
  try {
    profile = G.importProfile($('p-code').value); $('p-code').value = '';
    audio.play('confirm', { volume: 0.7 }); toast(`Loaded ${profile.driver.name}`, 'good'); showMenu();
  } catch (err) { toast(err.message, 'bad'); audio.play('error', { volume: 0.6 }); }
});
$('pd-rename').addEventListener('click', () => {
  const other = S.listProfiles().find((x) => x.id === detailId); if (!other) return;
  const target = profile && profile.id === detailId ? profile : other;
  if (!G.renameProfile(target, $('pd-name').value)) { toast('Type a name first', 'bad'); return; }
  toast('Saved', 'good'); showDetail(detailId);
});
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers: fall back */ }
  const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { /* nothing */ } t.remove(); return ok;
}
$('pd-copy').addEventListener('click', async () => {
  const ok = await copyText($('pd-code').textContent);
  toast(ok ? 'Code copied. Paste it somewhere safe.' : 'Copy failed: press and hold the code to copy it', ok ? 'good' : 'bad');
});
$('pd-share').addEventListener('click', () => {
  const name = $('pd-title').textContent;
  navigator.share({ title: `Autolite save · ${name}`, text: `My Autolite save (${name}). Load it from Profiles → Load a transfer code:\n${$('pd-code').textContent}` }).catch(() => {});
});
$('pd-play').addEventListener('click', () => { S.setActive(detailId); profile = G.loadProfile(); pv.key = null; showMenu(); });
$('pd-delete').addEventListener('click', () => {
  const name = $('pd-title').textContent;
  if (!confirm(`Delete ${name}? All their progress on this device is lost unless you saved the transfer code.`)) return;
  S.deleteProfile(detailId); profile = G.loadProfile(); pv.key = null;
  audio.play('wreck', { volume: 0.5 });
  profile ? showProfiles() : show('newname');
});

// settings
function showSettings() {
  $('s-music').value = settings.music; $('s-sfx').value = settings.sfx;
  $('s-engine').checked = settings.engine; $('s-vibrate').checked = settings.vibrate; $('s-shadows').checked = settings.shadows;
  $('s-erase-confirm').value = ''; $('s-erase').classList.add('off');
  show('settings');
}
function saveSet() {
  Object.assign(settings, { music: +$('s-music').value, sfx: +$('s-sfx').value, engine: $('s-engine').checked, vibrate: $('s-vibrate').checked, shadows: $('s-shadows').checked });
  S.saveSettings(settings); audio.setVolumes(settings);
  renderer.shadowMap.enabled = settings.shadows; sun.castShadow = settings.shadows;
  scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
}
['s-music', 's-sfx', 's-engine', 's-vibrate', 's-shadows'].forEach((id) => $(id).addEventListener('change', saveSet));
$('s-sfx').addEventListener('change', () => audio.play('coin', { volume: 0.7 }));
$('s-erase-confirm').addEventListener('input', () => $('s-erase').classList.toggle('off', $('s-erase-confirm').value.trim().toUpperCase() !== 'ERASE'));
$('s-erase').addEventListener('click', () => {
  if ($('s-erase-confirm').value.trim().toUpperCase() !== 'ERASE') { toast('Type ERASE first', 'bad'); return; }
  S.wipeEverything(); location.reload();
});

function measure() {
  const top = app.getBoundingClientRect().top;
  view.width = appW(); view.height = appH();
  view.top = $('hud').classList.contains('hidden') ? 0 : $('hud').getBoundingClientRect().bottom - top;
  const bottomEl = !$('controls').classList.contains('hidden') ? $('controls') : !$('results').classList.contains('hidden') ? $('results') : null;
  view.bottom = bottomEl ? appH() - (bottomEl.getBoundingClientRect().top - top) : 0;
  $('toast').style.top = `${view.top + 10}px`; // messages sit just under the HUD, off the road
  $('cutin').style.top = `${view.top + 54}px`;
}
addEventListener('resize', () => { renderer.setSize(appW(), appH()); measure(); });

// ---------- loop ----------
let last = performance.now();
function loop(now) {
  const real = Math.min(0.05, (now - last) / 1000); last = now;
  const dt = real * TIMESCALE * (warp.until > now ? warp.scale : 1);
  if (race && phase === 'attract' && !attractBusy) {
    race.step(dt); handleEvents();
    race.racers.forEach(placeCar);
    updateCamera(real);
    fx.update(dt, race.racers, looks, path.y, view.camera.position.clone().addScaledVector(view.dir, -1500), (view.camera.right - view.camera.left));
    if (race.racers.every((r) => r.finished || r.dnf) || race.clock > 300) startAttract(); // next show
  } else if (race && phase !== 'attract' && phase !== 'loading') {
    if (countdown > -1) {
      const n = Math.ceil(countdown - 0.5);
      if (phase === 'countdown' && n !== lastBeep && n <= 3) { lastBeep = n; audio.beep(n > 0 ? 660 : 1320, n > 0 ? 0.12 : 0.35, 0.3); }
      countdown -= real * TIMESCALE;
      setText('count', countdown > 0.5 ? String(Math.ceil(countdown - 0.5)) : 'GO!');
      setClass('count', 'hidden', countdown < -0.6);
      if (countdown <= 0 && phase === 'countdown') { phase = 'race'; buzz(30); }
    }
    if (phase === 'race' || phase === 'done') { race.step(dt); handleEvents(); }
    if (phase === 'race' && !player.finished && !player.dnf) audio.engineUpdate(player.v, player.nitroT > 0);
    race.racers.forEach(placeCar);
    const pg = looks.get(player).group;
    playerRing.position.set(pg.position.x, path.y + 0.03, pg.position.z);
    hud(dt);
    updateCamera(real);
    fx.update(dt, race.racers, looks, path.y, view.camera.position.clone().addScaledVector(view.dir, -1500), (view.camera.right - view.camera.left));
  } else view.update(real);
  renderer.render(scene, view.camera);
  if (screen === 'garage' && pv.car) { pv.car.group.rotation.y += real * 0.8; pv.renderer.render(pv.scene, pv.camera); }
  requestAnimationFrame(loop);
}
$('build').textContent = 'Build ' + BUILD;
// Home-screen apps keep the old page around. On launch and whenever the app comes back to the
// front, ask the server for the current build; if it's newer, reload while on a menu.
let updateReady = false;
async function checkUpdate() {
  if (BUILD === 'dev') return;
  try {
    const html = await (await fetch('race.html?check=' + Date.now(), { cache: 'no-store' })).text();
    const live = (html.match(/src\/race\.js\?v=([\w-]+)/) || [])[1];
    if (live && live !== BUILD) updateReady = true;
  } catch { /* offline: keep playing */ }
  if (updateReady && phase === 'attract') location.reload();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
setTimeout(checkUpdate, 1500);
measure();
setSeed(seed);
await startAttract();
requestAnimationFrame(loop);
// for poking at the race from the browser console
window.autolite = { get race() { return race; }, get player() { return player; }, get phase() { return phase; }, get screen() { return screen; }, mesh: (r) => looks.get(r).group };
